package dodo

import (
	"crypto/hmac"
	"crypto/sha256"
	"encoding/base64"
	"strconv"
	"strings"
	"time"
)

const maxWebhookAge = 5 * time.Minute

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
	tsSec, err := strconv.ParseInt(timestamp, 10, 64)
	if err != nil {
		return false
	}
	tsTime := time.Unix(tsSec, 0)
	diff := time.Since(tsTime)
	if diff < -maxWebhookAge || diff > maxWebhookAge {
		return false
	}

	var key []byte
	if strings.HasPrefix(secret, "whsec_") {
		decoded, err := base64.StdEncoding.DecodeString(strings.TrimPrefix(secret, "whsec_"))
		if err != nil || len(decoded) == 0 {
			return false
		}
		key = decoded
	} else {
		decoded, err := base64.StdEncoding.DecodeString(secret)
		if err == nil && len(decoded) > 0 {
			key = decoded
		} else {
			key = []byte(secret)
		}
	}

	signedPayload := webhookID + "." + timestamp + "." + string(body)
	mac := hmac.New(sha256.New, key)
	mac.Write([]byte(signedPayload))
	expected := base64.StdEncoding.EncodeToString(mac.Sum(nil))
	for _, sig := range strings.Split(signature, " ") {
		parts := strings.SplitN(sig, ",", 2)
		if len(parts) == 2 && parts[0] == "v1" && hmac.Equal([]byte(parts[1]), []byte(expected)) {
			return true
		}
	}
	return false
}
