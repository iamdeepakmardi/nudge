package main

import (
	"crypto/hmac"
	"crypto/sha256"
	"database/sql"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"io"
	"log"
	"net/http"
	"os"
	"strings"
	"sync/atomic"

	"github.com/joho/godotenv"
	_ "github.com/lib/pq"
)

type DodoEvent struct {
	Type string `json:"type"`
	Data struct {
		CustomerID     string `json:"customer_id"`
		SubscriptionID string `json:"subscription_id"`
		UserID         string `json:"user_id"`
		Plan           string `json:"plan"`
		Status         string `json:"status"`
	} `json:"data"`
}

var (
	webhooksProcessed uint64
	webhooksFailed    uint64
)

func verifySignature(body []byte, webhookID, timestamp, signature, secret string) bool {
	if webhookID == "" || timestamp == "" || signature == "" || secret == "" {
		return false
	}
	rawSecret := strings.TrimPrefix(secret, "whsec_")
	key, err := base64.StdEncoding.DecodeString(rawSecret)
	if err != nil {
		key = []byte(secret)
	}
	signedPayload := webhookID + "." + timestamp + "." + string(body)
	mac := hmac.New(sha256.New, key)
	mac.Write([]byte(signedPayload))
	expected := base64.StdEncoding.EncodeToString(mac.Sum(nil))
	for _, sig := range strings.Split(signature, " ") {
		parts := strings.SplitN(sig, ",", 2)
		if len(parts) == 2 && hmac.Equal([]byte(parts[1]), []byte(expected)) {
			return true
		}
	}
	return false
}

func resolvePlan(event DodoEvent) string {
	switch event.Type {
	case "subscription.cancelled", "subscription.expired":
		return "free"
	default:
		switch strings.ToLower(event.Data.Plan) {
		case "pro", "team", "free":
			return strings.ToLower(event.Data.Plan)
		default:
			if event.Data.Status == "active" {
				return "pro"
			}
			return "free"
		}
	}
}

func applySubscriptionUpdate(db *sql.DB, event DodoEvent) error {
	if db == nil || event.Data.CustomerID == "" {
		return nil
	}
	plan := resolvePlan(event)
	status := event.Data.Status
	if status == "" {
		if plan == "free" {
			status = "cancelled"
		} else {
			status = "active"
		}
	}

	tx, err := db.Begin()
	if err != nil {
		return err
	}
	defer func() { _ = tx.Rollback() }()

	if event.Data.UserID != "" {
		_, err = tx.Exec(`
			INSERT INTO "Subscription" ("id", "userId", "stripeCustomerId", "plan", "status", "updatedAt")
			VALUES (gen_random_uuid()::text, $1, $2, $3::"Plan", $4, NOW())
			ON CONFLICT ("userId") DO UPDATE
			SET "stripeCustomerId" = EXCLUDED."stripeCustomerId",
			    "plan" = EXCLUDED."plan",
			    "status" = EXCLUDED."status",
			    "updatedAt" = NOW()
		`, event.Data.UserID, event.Data.CustomerID, plan, status)
		if err != nil {
			return err
		}
		_, err = tx.Exec(`UPDATE "User" SET "plan" = $1::"Plan" WHERE "id" = $2`, plan, event.Data.UserID)
		if err != nil {
			return err
		}
	} else {
		_, err = tx.Exec(`
			UPDATE "Subscription"
			SET "plan" = $1::"Plan", "status" = $2, "updatedAt" = NOW()
			WHERE "stripeCustomerId" = $3
		`, plan, status, event.Data.CustomerID)
		if err != nil {
			return err
		}
		_, err = tx.Exec(`
			UPDATE "User" u
			SET "plan" = $1::"Plan"
			FROM "Subscription" s
			WHERE s."userId" = u."id" AND s."stripeCustomerId" = $2
		`, plan, event.Data.CustomerID)
		if err != nil {
			return err
		}
	}

	return tx.Commit()
}

func main() {
	_ = godotenv.Load("../../.env", ".env.local")

	port := os.Getenv("PORT")
	if port == "" {
		port = "4002"
	}
	webhookSecret := os.Getenv("DODO_WEBHOOK_SECRET")
	dbURL := os.Getenv("DATABASE_URL")

	var db *sql.DB
	if dbURL != "" {
		var err error
		db, err = sql.Open("postgres", dbURL)
		if err != nil {
			log.Printf("postgres open warning: %v", err)
		}
	}

	mux := http.NewServeMux()
	mux.HandleFunc("GET /health", func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{"status":"ok","service":"billing-service"}`))
	})

	mux.HandleFunc("GET /metrics", func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set("Content-Type", "text/plain; version=0.0.4")
		_, _ = fmt.Fprintf(
			w,
			"# HELP billing_webhooks_total Total processed Dodo billing webhooks\n# TYPE billing_webhooks_total counter\nbilling_webhooks_total %d\n# HELP billing_webhooks_failed_total Total failed Dodo billing webhooks\n# TYPE billing_webhooks_failed_total counter\nbilling_webhooks_failed_total %d\n",
			atomic.LoadUint64(&webhooksProcessed),
			atomic.LoadUint64(&webhooksFailed),
		)
	})

	mux.HandleFunc("POST /webhooks/dodo", func(w http.ResponseWriter, r *http.Request) {
		body, err := io.ReadAll(r.Body)
		if err != nil {
			atomic.AddUint64(&webhooksFailed, 1)
			http.Error(w, "bad body", http.StatusBadRequest)
			return
		}

		webhookID := r.Header.Get("webhook-id")
		timestamp := r.Header.Get("webhook-timestamp")
		signature := r.Header.Get("webhook-signature")

		if !verifySignature(body, webhookID, timestamp, signature, webhookSecret) {
			atomic.AddUint64(&webhooksFailed, 1)
			http.Error(w, "invalid signature", http.StatusUnauthorized)
			return
		}

		var event DodoEvent
		if err := json.Unmarshal(body, &event); err != nil {
			atomic.AddUint64(&webhooksFailed, 1)
			http.Error(w, "invalid json", http.StatusBadRequest)
			return
		}

		// Idempotency check in Postgres
		if db != nil && webhookID != "" {
			_, _ = db.Exec(`CREATE TABLE IF NOT EXISTS webhook_events (event_id TEXT PRIMARY KEY, processed_at TIMESTAMPTZ DEFAULT NOW())`)
			res, err := db.Exec(`INSERT INTO webhook_events (event_id) VALUES ($1) ON CONFLICT DO NOTHING`, webhookID)
			if err == nil {
				if rows, _ := res.RowsAffected(); rows == 0 {
					w.WriteHeader(http.StatusOK)
					_, _ = w.Write([]byte(`{"status":"duplicate_ignored"}`))
					return
				}
			}
		}

		if err := applySubscriptionUpdate(db, event); err != nil {
			atomic.AddUint64(&webhooksFailed, 1)
			log.Printf("failed updating subscription in postgres: %v", err)
			http.Error(w, "database error", http.StatusInternalServerError)
			return
		}

		atomic.AddUint64(&webhooksProcessed, 1)
		log.Printf("processed Dodo event: type=%s subscription=%s", event.Type, event.Data.SubscriptionID)
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{"status":"processed"}`))
	})

	log.Printf("Billing Service listening on http://localhost:%s", port)
	log.Fatal(http.ListenAndServe(":"+port, mux))
}
