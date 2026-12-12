package httpapi

import (
	"crypto/subtle"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log"
	"net/http"
	"net/url"
	"sync/atomic"

	"github.com/motivecho/billing-service/internal/config"
	"github.com/motivecho/billing-service/internal/db"
	"github.com/motivecho/billing-service/internal/dodo"
	"github.com/motivecho/billing-service/internal/plans"
)

type Handler struct {
	cfg               config.Config
	store             *db.Store
	webhooksProcessed uint64
	webhooksFailed    uint64
}

func NewHandler(cfg config.Config, store *db.Store) *Handler {
	return &Handler{cfg: cfg, store: store}
}

func (h *Handler) requireServiceAuth(next http.HandlerFunc) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if h.cfg.InternalServiceSecret == "" {
			if h.cfg.NodeEnv == "production" {
				writeJSON(w, http.StatusServiceUnavailable, map[string]string{"error": "internal service auth misconfigured"})
				return
			}
			next(w, r)
			return
		}
		token := r.Header.Get("x-service-token")
		if subtle.ConstantTimeCompare([]byte(token), []byte(h.cfg.InternalServiceSecret)) != 1 {
			writeJSON(w, http.StatusUnauthorized, map[string]string{"error": "unauthorized"})
			return
		}
		next(w, r)
	}
}

func (h *Handler) Routes() http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("GET /health", h.health)
	mux.HandleFunc("GET /metrics", h.metrics)
	mux.HandleFunc("GET /billing/{userId}", h.requireServiceAuth(h.getBilling))
	mux.HandleFunc("POST /checkout", h.requireServiceAuth(h.checkout))
	mux.HandleFunc("POST /portal", h.requireServiceAuth(h.portal))
	mux.HandleFunc("POST /cancel", h.requireServiceAuth(h.cancel))
	mux.HandleFunc("GET /invoices/{userId}", h.requireServiceAuth(h.getInvoices))
	mux.HandleFunc("GET /usage/{userId}", h.requireServiceAuth(h.getUsage))
	mux.HandleFunc("POST /webhooks/dodo", h.dodoWebhook)
	return mux
}

func writeJSON(w http.ResponseWriter, status int, payload any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(payload)
}

func (h *Handler) health(w http.ResponseWriter, _ *http.Request) {
	writeJSON(w, http.StatusOK, map[string]string{
		"status":  "ok",
		"service": "billing-service",
	})
}

func (h *Handler) metrics(w http.ResponseWriter, _ *http.Request) {
	w.Header().Set("Content-Type", "text/plain; version=0.0.4")
	_, _ = fmt.Fprintf(
		w,
		"# HELP billing_webhooks_total Total processed Dodo billing webhooks\n# TYPE billing_webhooks_total counter\nbilling_webhooks_total %d\n# HELP billing_webhooks_failed_total Total failed Dodo billing webhooks\n# TYPE billing_webhooks_failed_total counter\nbilling_webhooks_failed_total %d\n",
		atomic.LoadUint64(&h.webhooksProcessed),
		atomic.LoadUint64(&h.webhooksFailed),
	)
}

func (h *Handler) getBilling(w http.ResponseWriter, r *http.Request) {
	userID := r.PathValue("userId")
	if userID == "" {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "userId is required"})
		return
	}

	summary, err := h.store.GetBilling(userID)
	if errors.Is(err, db.ErrUserNotFound) {
		writeJSON(w, http.StatusNotFound, map[string]string{"error": "User not found"})
		return
	}
	if err != nil {
		log.Printf("getBilling error: %v", err)
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "database error"})
		return
	}

	writeJSON(w, http.StatusOK, summary)
}

type checkoutRequest struct {
	UserID string `json:"userId"`
	Plan   string `json:"plan"`
}

func (h *Handler) checkout(w http.ResponseWriter, r *http.Request) {
	r.Body = http.MaxBytesReader(w, r.Body, 64<<10)
	var req checkoutRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid json"})
		return
	}
	if req.UserID == "" || !plans.IsValid(req.Plan) {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "valid userId and plan are required"})
		return
	}

	if h.cfg.DodoCheckoutURL != "" && req.Plan != plans.Free {
		writeJSON(w, http.StatusOK, map[string]string{
			"checkoutUrl": fmt.Sprintf(
				"%s?plan=%s&userId=%s",
				h.cfg.DodoCheckoutURL,
				url.QueryEscape(req.Plan),
				url.QueryEscape(req.UserID),
			),
		})
		return
	}
	if h.cfg.DodoCheckoutURL == "" && req.Plan != plans.Free && h.cfg.NodeEnv == "production" {
		writeJSON(w, http.StatusServiceUnavailable, map[string]string{"error": "billing checkout provider not configured"})
		return
	}

	customerID := fmt.Sprintf("dodo_demo_%s", req.UserID)
	summary, err := h.store.UpsertSubscription(req.UserID, customerID, req.Plan, plans.StatusForPlan(req.Plan))
	if errors.Is(err, db.ErrUserNotFound) {
		writeJSON(w, http.StatusNotFound, map[string]string{"error": "User not found"})
		return
	}
	if err != nil {
		log.Printf("checkout error: %v", err)
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "database error"})
		return
	}

	writeJSON(w, http.StatusOK, summary)
}

type userActionRequest struct {
	UserID string `json:"userId"`
}

func (h *Handler) portal(w http.ResponseWriter, r *http.Request) {
	r.Body = http.MaxBytesReader(w, r.Body, 64<<10)
	var req userActionRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil || req.UserID == "" {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "userId is required"})
		return
	}

	summary, err := h.store.GetBilling(req.UserID)
	if errors.Is(err, db.ErrUserNotFound) {
		writeJSON(w, http.StatusNotFound, map[string]string{"error": "User not found"})
		return
	}
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "database error"})
		return
	}

	portalURL := ""
	if h.cfg.DodoCheckoutURL != "" {
		portalURL = fmt.Sprintf("%s?portal=1&userId=%s", h.cfg.DodoCheckoutURL, url.QueryEscape(req.UserID))
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"portalUrl": portalURL,
		"plan":      summary.Plan,
		"mode":      map[bool]string{true: "dodo", false: "local"}[portalURL != ""],
	})
}

func (h *Handler) cancel(w http.ResponseWriter, r *http.Request) {
	r.Body = http.MaxBytesReader(w, r.Body, 64<<10)
	var req userActionRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil || req.UserID == "" {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "userId is required"})
		return
	}

	summary, err := h.store.CancelSubscription(req.UserID)
	if errors.Is(err, db.ErrUserNotFound) {
		writeJSON(w, http.StatusNotFound, map[string]string{"error": "User not found"})
		return
	}
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "database error"})
		return
	}

	writeJSON(w, http.StatusOK, summary)
}

func (h *Handler) getInvoices(w http.ResponseWriter, r *http.Request) {
	userID := r.PathValue("userId")
	if userID == "" {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "userId is required"})
		return
	}

	invoices, err := h.store.ListInvoices(userID)
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "database error"})
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"invoices": invoices})
}

func (h *Handler) getUsage(w http.ResponseWriter, r *http.Request) {
	userID := r.PathValue("userId")
	if userID == "" {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "userId is required"})
		return
	}

	usage, err := h.store.GetUsage(userID)
	if errors.Is(err, db.ErrUserNotFound) {
		writeJSON(w, http.StatusNotFound, map[string]string{"error": "User not found"})
		return
	}
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "database error"})
		return
	}
	writeJSON(w, http.StatusOK, usage)
}

func (h *Handler) dodoWebhook(w http.ResponseWriter, r *http.Request) {
	r.Body = http.MaxBytesReader(w, r.Body, 1<<20)
	body, err := io.ReadAll(r.Body)
	if err != nil {
		atomic.AddUint64(&h.webhooksFailed, 1)
		http.Error(w, "bad body", http.StatusBadRequest)
		return
	}

	webhookID := r.Header.Get("webhook-id")
	timestamp := r.Header.Get("webhook-timestamp")
	signature := r.Header.Get("webhook-signature")

	if !dodo.VerifySignature(body, webhookID, timestamp, signature, h.cfg.DodoWebhookSecret) {
		atomic.AddUint64(&h.webhooksFailed, 1)
		http.Error(w, "invalid signature", http.StatusUnauthorized)
		return
	}

	var event dodo.DodoEvent
	if err := json.Unmarshal(body, &event); err != nil {
		atomic.AddUint64(&h.webhooksFailed, 1)
		http.Error(w, "invalid json", http.StatusBadRequest)
		return
	}

	dup, err := h.store.ProcessWebhookEvent(webhookID, event)
	if err != nil {
		atomic.AddUint64(&h.webhooksFailed, 1)
		log.Printf("failed updating subscription in postgres: %v", err)
		http.Error(w, "database error", http.StatusInternalServerError)
		return
	}
	if dup {
		writeJSON(w, http.StatusOK, map[string]string{"status": "duplicate_ignored"})
		return
	}

	atomic.AddUint64(&h.webhooksProcessed, 1)
	log.Printf("processed Dodo event: type=%s subscription=%s", event.Type, event.Data.SubscriptionID)
	writeJSON(w, http.StatusOK, map[string]string{"status": "processed"})
}
