package dodo

import (
	"crypto/hmac"
	"crypto/sha256"
	"encoding/base64"
	"strings"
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

func VerifySignature(body []byte, webhookID, timestamp, signature, secret string) bool {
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
