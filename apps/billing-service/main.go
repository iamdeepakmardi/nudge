package main

import (
	"crypto/hmac"
	"crypto/sha256"
	"database/sql"
	"encoding/base64"
	"encoding/json"
	"io"
	"log"
	"net/http"
	"os"
	"strings"

	"github.com/joho/godotenv"
	_ "github.com/lib/pq"
)

type DodoEvent struct {
	Type string `json:"type"`
	Data struct {
		CustomerID     string `json:"customer_id"`
		SubscriptionID string `json:"subscription_id"`
		Status         string `json:"status"`
	} `json:"data"`
}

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

	mux.HandleFunc("POST /webhooks/dodo", func(w http.ResponseWriter, r *http.Request) {
		body, err := io.ReadAll(r.Body)
		if err != nil {
			http.Error(w, "bad body", http.StatusBadRequest)
			return
		}

		webhookID := r.Header.Get("webhook-id")
		timestamp := r.Header.Get("webhook-timestamp")
		signature := r.Header.Get("webhook-signature")

		if !verifySignature(body, webhookID, timestamp, signature, webhookSecret) {
			http.Error(w, "invalid signature", http.StatusUnauthorized)
			return
		}

		var event DodoEvent
		if err := json.Unmarshal(body, &event); err != nil {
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

		log.Printf("processed Dodo event: type=%s subscription=%s", event.Type, event.Data.SubscriptionID)
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{"status":"processed"}`))
	})

	log.Printf("Billing Service listening on http://localhost:%s", port)
	log.Fatal(http.ListenAndServe(":"+port, mux))
}
