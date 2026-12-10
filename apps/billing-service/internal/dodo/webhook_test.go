package dodo

import (
	"crypto/hmac"
	"crypto/sha256"
	"encoding/base64"
	"fmt"
	"testing"
	"time"
)

func signTestPayload(body []byte, webhookID, timestamp, secret string) string {
	raw := base64.StdEncoding.EncodeToString([]byte(secret))
	key, _ := base64.StdEncoding.DecodeString(raw)
	mac := hmac.New(sha256.New, key)
	mac.Write([]byte(webhookID + "." + timestamp + "." + string(body)))
	return "v1," + base64.StdEncoding.EncodeToString(mac.Sum(nil))
}

func TestVerifySignature(t *testing.T) {
	body := []byte(`{"type":"subscription.active"}`)
	webhookID := "msg_123"
	timestamp := fmt.Sprintf("%d", time.Now().Unix())
	rawSecret := "supersecretkey123"
	whsecSecret := "whsec_" + base64.StdEncoding.EncodeToString([]byte(rawSecret))
	validSig := signTestPayload(body, webhookID, timestamp, rawSecret)

	if !VerifySignature(body, webhookID, timestamp, validSig, whsecSecret) {
		t.Fatal("expected valid signature to verify")
	}

	// Multiple space-separated signatures should succeed if at least one matches
	if !VerifySignature(body, webhookID, timestamp, "v1,bad "+validSig, whsecSecret) {
		t.Fatal("expected matching signature in list to verify")
	}

	// Invalid signature
	if VerifySignature(body, webhookID, timestamp, "v1,invalidsig", whsecSecret) {
		t.Fatal("expected invalid signature to fail")
	}

	// Missing headers or secret
	if VerifySignature(body, "", timestamp, validSig, whsecSecret) {
		t.Fatal("expected missing webhookID to fail")
	}
	if VerifySignature(body, webhookID, "", validSig, whsecSecret) {
		t.Fatal("expected missing timestamp to fail")
	}
	if VerifySignature(body, webhookID, timestamp, "", whsecSecret) {
		t.Fatal("expected empty signature to fail")
	}
	if VerifySignature(body, webhookID, timestamp, validSig, "") {
		t.Fatal("expected empty secret to fail")
	}

	// Stale timestamp (> 5 minutes old) should be rejected to prevent replay
	staleTs := fmt.Sprintf("%d", time.Now().Add(-10*time.Minute).Unix())
	staleSig := signTestPayload(body, webhookID, staleTs, rawSecret)
	if VerifySignature(body, webhookID, staleTs, staleSig, whsecSecret) {
		t.Fatal("expected stale timestamp to fail")
	}

	// Non-v1 signature prefix should be rejected
	v2Sig := "v2," + validSig[3:]
	if VerifySignature(body, webhookID, timestamp, v2Sig, whsecSecret) {
		t.Fatal("expected non-v1 signature prefix to fail")
	}
}
