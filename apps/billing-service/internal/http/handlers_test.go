package httpapi

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/motivecho/billing-service/internal/config"
	"github.com/motivecho/billing-service/internal/db"
)

func TestHealthAndMetrics(t *testing.T) {
	h := NewHandler(config.Config{}, nil)
	router := h.Routes()

	req := httptest.NewRequest(http.MethodGet, "/health", nil)
	rec := httptest.NewRecorder()
	router.ServeHTTP(rec, req)

	if rec.Code != http.StatusOK {
		t.Fatalf("GET /health status = %d, want 200", rec.Code)
	}
	var healthBody map[string]string
	if err := json.Unmarshal(rec.Body.Bytes(), &healthBody); err != nil {
		t.Fatalf("invalid json from /health: %v", err)
	}
	if healthBody["status"] != "ok" || healthBody["service"] != "billing-service" {
		t.Fatalf("unexpected /health payload: %+v", healthBody)
	}

	mReq := httptest.NewRequest(http.MethodGet, "/metrics", nil)
	mRec := httptest.NewRecorder()
	router.ServeHTTP(mRec, mReq)

	if mRec.Code != http.StatusOK {
		t.Fatalf("GET /metrics status = %d, want 200", mRec.Code)
	}
	if !strings.Contains(mRec.Body.String(), "billing_webhooks_total") {
		t.Fatalf("expected billing_webhooks_total in /metrics output")
	}
}

func TestCheckoutValidationAndHostedURL(t *testing.T) {
	h := NewHandler(config.Config{DodoCheckoutURL: "https://checkout.dodopayments.com/buy"}, nil)
	router := h.Routes()

	// Invalid JSON
	req := httptest.NewRequest(http.MethodPost, "/checkout", strings.NewReader("{bad"))
	rec := httptest.NewRecorder()
	router.ServeHTTP(rec, req)
	if rec.Code != http.StatusBadRequest {
		t.Fatalf("invalid json status = %d, want 400", rec.Code)
	}

	// Invalid plan
	req = httptest.NewRequest(http.MethodPost, "/checkout", strings.NewReader(`{"userId":"u1","plan":"enterprise"}`))
	rec = httptest.NewRecorder()
	router.ServeHTTP(rec, req)
	if rec.Code != http.StatusBadRequest {
		t.Fatalf("invalid plan status = %d, want 400", rec.Code)
	}

	// Valid hosted checkout URL
	req = httptest.NewRequest(http.MethodPost, "/checkout", strings.NewReader(`{"userId":"u1","plan":"pro"}`))
	rec = httptest.NewRecorder()
	router.ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("valid checkout status = %d, want 200", rec.Code)
	}
	var body map[string]string
	if err := json.Unmarshal(rec.Body.Bytes(), &body); err != nil {
		t.Fatalf("invalid checkout json: %v", err)
	}
	if !strings.Contains(body["checkoutUrl"], "plan=pro&userId=u1") {
		t.Fatalf("unexpected checkoutUrl: %q", body["checkoutUrl"])
	}
}

func TestDodoWebhookRejectsInvalidSignature(t *testing.T) {
	h := NewHandler(config.Config{DodoWebhookSecret: "whsec_dGVzdHNlY3JldA=="}, nil)
	router := h.Routes()

	req := httptest.NewRequest(http.MethodPost, "/webhooks/dodo", strings.NewReader(`{"type":"subscription.active"}`))
	req.Header.Set("webhook-id", "msg_1")
	req.Header.Set("webhook-timestamp", "1700000000")
	req.Header.Set("webhook-signature", "v1,wrong")
	rec := httptest.NewRecorder()
	router.ServeHTTP(rec, req)

	if rec.Code != http.StatusUnauthorized {
		t.Fatalf("invalid webhook signature status = %d, want 401", rec.Code)
	}

	mReq := httptest.NewRequest(http.MethodGet, "/metrics", nil)
	mRec := httptest.NewRecorder()
	router.ServeHTTP(mRec, mReq)
	if !strings.Contains(mRec.Body.String(), "billing_webhooks_failed_total 1") {
		t.Fatalf("expected billing_webhooks_failed_total 1 in /metrics, got:\n%s", mRec.Body.String())
	}
}

func TestInternalServiceAuthRejectsMissingToken(t *testing.T) {
	h := NewHandler(config.Config{InternalServiceSecret: "top-secret"}, db.NewStore(nil))
	router := h.Routes()

	req := httptest.NewRequest(http.MethodGet, "/billing/u1", nil)
	rec := httptest.NewRecorder()
	router.ServeHTTP(rec, req)
	if rec.Code != http.StatusUnauthorized {
		t.Fatalf("GET /billing/u1 without token status = %d, want 401", rec.Code)
	}

	req2 := httptest.NewRequest(http.MethodGet, "/billing/u1", nil)
	req2.Header.Set("x-service-token", "top-secret")
	rec2 := httptest.NewRecorder()
	router.ServeHTTP(rec2, req2)
	if rec2.Code != http.StatusOK {
		t.Fatalf("GET /billing/u1 with valid token status = %d, want 200", rec2.Code)
	}
}

func TestProductionFailClosedServiceAuthAndCheckout(t *testing.T) {
	h := NewHandler(config.Config{NodeEnv: "production"}, db.NewStore(nil))
	router := h.Routes()

	req := httptest.NewRequest(http.MethodGet, "/billing/u1", nil)
	rec := httptest.NewRecorder()
	router.ServeHTTP(rec, req)
	if rec.Code != http.StatusServiceUnavailable {
		t.Fatalf("production GET /billing/u1 without secret = %d, want 503", rec.Code)
	}

	hWithSecret := NewHandler(config.Config{NodeEnv: "production", InternalServiceSecret: "sec"}, db.NewStore(nil))
	r2 := hWithSecret.Routes()
	reqCheckout := httptest.NewRequest(http.MethodPost, "/checkout", strings.NewReader(`{"userId":"u1","plan":"pro"}`))
	reqCheckout.Header.Set("x-service-token", "sec")
	recCheckout := httptest.NewRecorder()
	r2.ServeHTTP(recCheckout, reqCheckout)
	if recCheckout.Code != http.StatusServiceUnavailable {
		t.Fatalf("production checkout without DodoCheckoutURL = %d, want 503", recCheckout.Code)
	}
}

func TestPortalCancelInvoicesAndUsageHandlers(t *testing.T) {
	h := NewHandler(config.Config{DodoCheckoutURL: "https://pay.dodo.test/checkout"}, db.NewStore(nil))
	router := h.Routes()

	portalReq := httptest.NewRequest(http.MethodPost, "/portal", strings.NewReader(`{"userId":"u1"}`))
	portalRec := httptest.NewRecorder()
	router.ServeHTTP(portalRec, portalReq)
	if portalRec.Code != http.StatusOK || !strings.Contains(portalRec.Body.String(), "portal=1") {
		t.Fatalf("POST /portal = %d %s", portalRec.Code, portalRec.Body.String())
	}

	cancelReq := httptest.NewRequest(http.MethodPost, "/cancel", strings.NewReader(`{"userId":"u1"}`))
	cancelRec := httptest.NewRecorder()
	router.ServeHTTP(cancelRec, cancelReq)
	if cancelRec.Code != http.StatusOK || !strings.Contains(cancelRec.Body.String(), "cancelled") {
		t.Fatalf("POST /cancel = %d %s", cancelRec.Code, cancelRec.Body.String())
	}

	invReq := httptest.NewRequest(http.MethodGet, "/invoices/u1", nil)
	invRec := httptest.NewRecorder()
	router.ServeHTTP(invRec, invReq)
	if invRec.Code != http.StatusOK {
		t.Fatalf("GET /invoices/u1 = %d", invRec.Code)
	}

	usageReq := httptest.NewRequest(http.MethodGet, "/usage/u1", nil)
	usageRec := httptest.NewRecorder()
	router.ServeHTTP(usageRec, usageReq)
	if usageRec.Code != http.StatusOK {
		t.Fatalf("GET /usage/u1 = %d", usageRec.Code)
	}
}
