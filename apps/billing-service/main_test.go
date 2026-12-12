package main

import (
	"bytes"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/motivecho/billing-service/internal/config"
	"github.com/motivecho/billing-service/internal/db"
	"github.com/motivecho/billing-service/internal/dodo"
	httpapi "github.com/motivecho/billing-service/internal/http"
	"github.com/motivecho/billing-service/internal/plans"
)

func TestVerifySignature(t *testing.T) {
	secret := "whsec_" + base64.StdEncoding.EncodeToString([]byte("super-secret-key"))
	webhookID := "msg_123"
	timestamp := fmt.Sprintf("%d", time.Now().Unix())
	body := []byte(`{"type":"subscription.active","data":{"customer_id":"cus_1","plan":"pro"}}`)

	key := []byte("super-secret-key")
	mac := hmac.New(sha256.New, key)
	mac.Write([]byte(webhookID + "." + timestamp + "." + string(body)))
	sig := "v1," + base64.StdEncoding.EncodeToString(mac.Sum(nil))

	if !dodo.VerifySignature(body, webhookID, timestamp, sig, secret) {
		t.Fatal("expected valid signature to pass")
	}
	if dodo.VerifySignature(body, webhookID, timestamp, "v1,invalid", secret) {
		t.Fatal("expected invalid signature to fail")
	}
}

func TestResolvePlan(t *testing.T) {
	if got := plans.ResolveFromWebhook("subscription.active", "team", "active"); got != "team" {
		t.Fatalf("expected team, got %s", got)
	}
	if got := plans.ResolveFromWebhook("subscription.cancelled", "team", "cancelled"); got != "free" {
		t.Fatalf("expected free on cancel, got %s", got)
	}
}

func TestCheckoutAndGetBillingHandlers(t *testing.T) {
	handler := httpapi.NewHandler(config.Config{}, db.NewStore(nil))
	routes := handler.Routes()

	req := httptest.NewRequest(http.MethodPost, "/checkout", bytes.NewBufferString(`{"userId":"user-1","plan":"pro"}`))
	rec := httptest.NewRecorder()
	routes.ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("expected 200 from checkout, got %d", rec.Code)
	}

	var resp map[string]any
	if err := json.Unmarshal(rec.Body.Bytes(), &resp); err != nil {
		t.Fatalf("invalid json response: %v", err)
	}
	if resp["plan"] != "pro" {
		t.Fatalf("expected plan pro, got %v", resp["plan"])
	}

	req2 := httptest.NewRequest(http.MethodGet, "/billing/user-1", nil)
	rec2 := httptest.NewRecorder()
	routes.ServeHTTP(rec2, req2)
	if rec2.Code != http.StatusOK {
		t.Fatalf("expected 200 from getBilling, got %d", rec2.Code)
	}
}
