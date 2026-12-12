package db

import (
	"github.com/motivecho/billing-service/internal/dodo"
	"github.com/motivecho/billing-service/internal/plans"
)

// ProcessWebhookEvent atomically records the webhook ID and applies the subscription update.
func (s *Store) ProcessWebhookEvent(webhookID string, event dodo.DodoEvent) (duplicate bool, err error) {
	if s.db == nil {
		return false, nil
	}
	if _, err := s.db.Exec(`CREATE TABLE IF NOT EXISTS webhook_events (event_id TEXT PRIMARY KEY, processed_at TIMESTAMPTZ DEFAULT NOW())`); err != nil {
		return false, err
	}

	tx, err := s.db.Begin()
	if err != nil {
		return false, err
	}
	defer func() { _ = tx.Rollback() }()

	if webhookID != "" {
		res, err := tx.Exec(`INSERT INTO webhook_events (event_id) VALUES ($1) ON CONFLICT DO NOTHING`, webhookID)
		if err != nil {
			return false, err
		}
		rows, err := res.RowsAffected()
		if err != nil {
			return false, err
		}
		if rows == 0 {
			return true, nil
		}
	}

	if event.Data.CustomerID != "" {
		plan := plans.ResolveFromWebhook(event.Type, event.Data.Plan, event.Data.Status)
		status := event.Data.Status
		if status == "" {
			if plan == plans.Free {
				status = "cancelled"
			} else {
				status = "active"
			}
		}

		if event.Data.UserID != "" {
			_, err = tx.Exec(`
				INSERT INTO "Subscription" ("id", "userId", "dodoCustomerId", "plan", "status", "updatedAt")
				VALUES (gen_random_uuid()::text, $1, $2, $3::"Plan", $4, NOW())
				ON CONFLICT ("userId") DO UPDATE
				SET "dodoCustomerId" = EXCLUDED."dodoCustomerId",
				    "plan" = EXCLUDED."plan",
				    "status" = EXCLUDED."status",
				    "updatedAt" = NOW()
			`, event.Data.UserID, event.Data.CustomerID, plan, status)
			if err != nil {
				return false, err
			}
			if _, err = tx.Exec(`UPDATE "User" SET "plan" = $1::"Plan" WHERE "id" = $2`, plan, event.Data.UserID); err != nil {
				return false, err
			}
		} else {
			if _, err = tx.Exec(`
				UPDATE "Subscription"
				SET "plan" = $1::"Plan", "status" = $2, "updatedAt" = NOW()
				WHERE "dodoCustomerId" = $3
			`, plan, status, event.Data.CustomerID); err != nil {
				return false, err
			}
			if _, err = tx.Exec(`
				UPDATE "User" u
				SET "plan" = $1::"Plan"
				FROM "Subscription" s
				WHERE s."userId" = u."id" AND s."dodoCustomerId" = $2
			`, plan, event.Data.CustomerID); err != nil {
				return false, err
			}
		}
	}

	if err := tx.Commit(); err != nil {
		return false, err
	}
	return false, nil
}
