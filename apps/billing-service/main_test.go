package main

import (
	"crypto/hmac"
	"crypto/sha256"
	"encoding/base64"
	"testing"
)

func TestVerifySignature(t *testing.T) {
	secret := "whsec_" + base64.StdEncoding.EncodeToString([]byte("super-secret-key"))
	webhookID := "msg_123"
	timestamp := "1700000000"
	body := []byte(`{"type":"subscription.active","data":{"customer_id":"cus_1","plan":"pro"}}`)

	key := []byte("super-secret-key")
	mac := hmac.New(sha256.New, key)
	mac.Write([]byte(webhookID + "." + timestamp + "." + string(body)))
	sig := "v1," + base64.StdEncoding.EncodeToString(mac.Sum(nil))

	if !verifySignature(body, webhookID, timestamp, sig, secret) {
		t.Fatal("expected valid signature to pass")
	}
	if verifySignature(body, webhookID, timestamp, "v1,invalid", secret) {
		t.Fatal("expected invalid signature to fail")
	}
}

func TestResolvePlan(t *testing.T) {
	var ev DodoEvent
	ev.Type = "subscription.active"
	ev.Data.Plan = "team"
	if got := resolvePlan(ev); got != "team" {
		t.Fatalf("expected team, got %s", got)
	}

	ev.Type = "subscription.cancelled"
	if got := resolvePlan(ev); got != "free" {
		t.Fatalf("expected free on cancel, got %s", got)
	}
}
