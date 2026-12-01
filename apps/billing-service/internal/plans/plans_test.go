package plans

import "testing"

func TestIsValid(t *testing.T) {
	valid := []string{Free, Pro, Team}
	for _, p := range valid {
		if !IsValid(p) {
			t.Errorf("expected IsValid(%q) = true", p)
		}
	}
	for _, p := range []string{"", "enterprise", "PRO"} {
		if IsValid(p) {
			t.Errorf("expected IsValid(%q) = false", p)
		}
	}
}

func TestStatusForPlan(t *testing.T) {
	if got := StatusForPlan(Free); got != "inactive" {
		t.Errorf("StatusForPlan(free) = %q, want inactive", got)
	}
	if got := StatusForPlan(Pro); got != "active" {
		t.Errorf("StatusForPlan(pro) = %q, want active", got)
	}
	if got := StatusForPlan(Team); got != "active" {
		t.Errorf("StatusForPlan(team) = %q, want active", got)
	}
}

func TestResolveFromWebhook(t *testing.T) {
	cases := []struct {
		eventType string
		rawPlan   string
		status    string
		want      string
	}{
		{"subscription.cancelled", "pro", "cancelled", Free},
		{"subscription.expired", "team", "expired", Free},
		{"subscription.active", "Team", "active", Team},
		{"subscription.active", "unknown", "active", Pro},
		{"subscription.updated", "unknown", "inactive", Free},
	}

	for _, tc := range cases {
		if got := ResolveFromWebhook(tc.eventType, tc.rawPlan, tc.status); got != tc.want {
			t.Errorf("ResolveFromWebhook(%q, %q, %q) = %q, want %q",
				tc.eventType, tc.rawPlan, tc.status, got, tc.want)
		}
	}
}
