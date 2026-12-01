package db

import (
	"github.com/nudge/billing-service/internal/dodo"
	"github.com/nudge/billing-service/internal/plans"
)

func (s *Store) RecordWebhookEvent(webhookID string) (duplicate bool, err error) {
	if s.db == nil || webhookID == "" {
		return false, nil
	}
	_, _ = s.db.Exec(`CREATE TABLE IF NOT EXISTS webhook_events (event_id TEXT PRIMARY KEY, processed_at TIMESTAMPTZ DEFAULT NOW())`)
	res, err := s.db.Exec(`INSERT INTO webhook_events (event_id) VALUES ($1) ON CONFLICT DO NOTHING`, webhookID)
	if err != nil {
		return false, nil
	}
	rows, _ := res.RowsAffected()
	return rows == 0, nil
}

func (s *Store) ApplyWebhookUpdate(event dodo.DodoEvent) error {
	if s.db == nil || event.Data.CustomerID == "" {
		return nil
	}
	plan := plans.ResolveFromWebhook(event.Type, event.Data.Plan, event.Data.Status)
	status := event.Data.Status
	if status == "" {
		if plan == plans.Free {
			status = "cancelled"
		} else {
			status = "active"
		}
	}

	tx, err := s.db.Begin()
	if err != nil {
		return err
	}
	defer func() { _ = tx.Rollback() }()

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
			WHERE "dodoCustomerId" = $3
		`, plan, status, event.Data.CustomerID)
		if err != nil {
			return err
		}
		_, err = tx.Exec(`
			UPDATE "User" u
			SET "plan" = $1::"Plan"
			FROM "Subscription" s
			WHERE s."userId" = u."id" AND s."dodoCustomerId" = $2
		`, plan, event.Data.CustomerID)
		if err != nil {
			return err
		}
	}

	return tx.Commit()
}
