package plans

import "strings"

const (
	Free = "free"
	Pro  = "pro"
	Team = "team"
)

type Product struct {
	Plan          string `json:"plan"`
	DodoProductID string `json:"dodoProductId,omitempty"`
}

func IsValid(plan string) bool {
	switch plan {
	case Free, Pro, Team:
		return true
	default:
		return false
	}
}

func StatusForPlan(plan string) string {
	if plan == Free {
		return "inactive"
	}
	return "active"
}

func ResolveFromWebhook(eventType, rawPlan, status string) string {
	switch eventType {
	case "subscription.cancelled", "subscription.expired":
		return Free
	default:
		normalized := strings.ToLower(rawPlan)
		if IsValid(normalized) {
			return normalized
		}
		if status == "active" {
			return Pro
		}
		return Free
	}
}
