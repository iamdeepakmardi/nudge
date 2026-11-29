package db

import (
	"database/sql"
	"errors"
	"time"

	"github.com/nudge/billing-service/internal/dodo"
	"github.com/nudge/billing-service/internal/plans"
)

var ErrUserNotFound = errors.New("user not found")

type Subscription struct {
	ID                string     `json:"id"`
	UserID            string     `json:"userId"`
	DodoCustomerID    string     `json:"dodoCustomerId"`
	Plan              string     `json:"plan"`
	Status            string     `json:"status"`
	CancelAtPeriodEnd bool       `json:"cancelAtPeriodEnd"`
	CurrentPeriodEnd  *time.Time `json:"currentPeriodEnd,omitempty"`
	UpdatedAt         time.Time  `json:"updatedAt"`
}

type Invoice struct {
	ID          string    `json:"id"`
	UserID      string    `json:"userId"`
	AmountCents int       `json:"amountCents"`
	Currency    string    `json:"currency"`
	Status      string    `json:"status"`
	Description string    `json:"description,omitempty"`
	InvoiceURL  string    `json:"invoiceUrl,omitempty"`
	CreatedAt   time.Time `json:"createdAt"`
}

type UsageSummary struct {
	Plan          string  `json:"plan"`
	MeetingsUsed  int     `json:"meetingsUsed"`
	MeetingsLimit int     `json:"meetingsLimit"`
	MinutesUsed   float64 `json:"minutesUsed"`
	MinutesLimit  float64 `json:"minutesLimit"`
}

type BillingSummary struct {
	Plan         string        `json:"plan"`
	Subscription *Subscription `json:"subscription"`
}

type Store struct {
	db *sql.DB
}

func NewStore(db *sql.DB) *Store {
	return &Store{db: db}
}

func (s *Store) GetBilling(userID string) (*BillingSummary, error) {
	if s.db == nil {
		return &BillingSummary{Plan: plans.Free, Subscription: nil}, nil
	}

	var plan string
	err := s.db.QueryRow(`SELECT "plan"::text FROM "User" WHERE "id" = $1`, userID).Scan(&plan)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, ErrUserNotFound
	}
	if err != nil {
		return nil, err
	}

	var sub Subscription
	err = s.db.QueryRow(`
		SELECT "id", "userId", "dodoCustomerId", "plan"::text, "status", "updatedAt"
		FROM "Subscription"
		WHERE "userId" = $1
	`, userID).Scan(&sub.ID, &sub.UserID, &sub.DodoCustomerID, &sub.Plan, &sub.Status, &sub.UpdatedAt)
	if errors.Is(err, sql.ErrNoRows) {
		return &BillingSummary{Plan: plan, Subscription: nil}, nil
	}
	if err != nil {
		return nil, err
	}

	return &BillingSummary{Plan: plan, Subscription: &sub}, nil
}

func (s *Store) UpsertSubscription(userID, customerID, plan, status string) (*BillingSummary, error) {
	if s.db == nil {
		return &BillingSummary{
			Plan: plan,
			Subscription: &Subscription{
				UserID:         userID,
				DodoCustomerID: customerID,
				Plan:           plan,
				Status:         status,
				UpdatedAt:      time.Now().UTC(),
			},
		}, nil
	}

	tx, err := s.db.Begin()
	if err != nil {
		return nil, err
	}
	defer func() { _ = tx.Rollback() }()

	res, err := tx.Exec(`UPDATE "User" SET "plan" = $1::"Plan" WHERE "id" = $2`, plan, userID)
	if err != nil {
		return nil, err
	}
	if rows, _ := res.RowsAffected(); rows == 0 {
		return nil, ErrUserNotFound
	}

	var sub Subscription
	err = tx.QueryRow(`
		INSERT INTO "Subscription" ("id", "userId", "dodoCustomerId", "plan", "status", "updatedAt")
		VALUES (gen_random_uuid()::text, $1, $2, $3::"Plan", $4, NOW())
		ON CONFLICT ("userId") DO UPDATE
		SET "plan" = EXCLUDED."plan",
		    "status" = EXCLUDED."status",
		    "updatedAt" = NOW()
		RETURNING "id", "userId", "dodoCustomerId", "plan"::text, "status", "updatedAt"
	`, userID, customerID, plan, status).Scan(
		&sub.ID, &sub.UserID, &sub.DodoCustomerID, &sub.Plan, &sub.Status, &sub.UpdatedAt,
	)
	if err != nil {
		return nil, err
	}

	if err := tx.Commit(); err != nil {
		return nil, err
	}

	if plan == plans.Pro || plan == plans.Team {
		amount := 1900
		if plan == plans.Team {
			amount = 4900
		}
		_, _ = s.db.Exec(`
			INSERT INTO "Invoice" ("id", "userId", "subscriptionId", "amountCents", "currency", "status", "description", "createdAt")
			VALUES (gen_random_uuid()::text, $1, $2, $3, 'USD', 'paid', $4, NOW())
		`, userID, sub.ID, amount, "Nudge "+plan+" subscription")
	}

	return &BillingSummary{Plan: plan, Subscription: &sub}, nil
}

func (s *Store) CancelSubscription(userID string) (*BillingSummary, error) {
	if s.db == nil {
		return &BillingSummary{
			Plan: plans.Free,
			Subscription: &Subscription{
				UserID:            userID,
				Plan:              plans.Free,
				Status:            "cancelled",
				CancelAtPeriodEnd: true,
				UpdatedAt:         time.Now().UTC(),
			},
		}, nil
	}

	tx, err := s.db.Begin()
	if err != nil {
		return nil, err
	}
	defer func() { _ = tx.Rollback() }()

	res, err := tx.Exec(`UPDATE "User" SET "plan" = 'free'::"Plan" WHERE "id" = $1`, userID)
	if err != nil {
		return nil, err
	}
	if rows, _ := res.RowsAffected(); rows == 0 {
		return nil, ErrUserNotFound
	}

	_, _ = tx.Exec(`
		UPDATE "Subscription"
		SET "plan" = 'free'::"Plan", "status" = 'cancelled', "cancelAtPeriodEnd" = true, "updatedAt" = NOW()
		WHERE "userId" = $1
	`, userID)

	if err := tx.Commit(); err != nil {
		return nil, err
	}
	return s.GetBilling(userID)
}

func (s *Store) ListInvoices(userID string) ([]Invoice, error) {
	if s.db == nil {
		return []Invoice{}, nil
	}
	rows, err := s.db.Query(`
		SELECT "id", "userId", "amountCents", "currency", "status", COALESCE("description", ''), COALESCE("invoiceUrl", ''), "createdAt"
		FROM "Invoice"
		WHERE "userId" = $1
		ORDER BY "createdAt" DESC
		LIMIT 25
	`, userID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	invoices := []Invoice{}
	for rows.Next() {
		var inv Invoice
		if err := rows.Scan(&inv.ID, &inv.UserID, &inv.AmountCents, &inv.Currency, &inv.Status, &inv.Description, &inv.InvoiceURL, &inv.CreatedAt); err != nil {
			return nil, err
		}
		invoices = append(invoices, inv)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	return invoices, nil
}

func (s *Store) GetUsage(userID string) (*UsageSummary, error) {
	if s.db == nil {
		return &UsageSummary{
			Plan:          plans.Free,
			MeetingsUsed:  0,
			MeetingsLimit: 5,
			MinutesUsed:   0,
			MinutesLimit:  120,
		}, nil
	}

	var plan string
	err := s.db.QueryRow(`SELECT "plan"::text FROM "User" WHERE "id" = $1`, userID).Scan(&plan)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, ErrUserNotFound
	}
	if err != nil {
		return nil, err
	}

	var meetingsCount int
	var totalSeconds float64
	_ = s.db.QueryRow(`
		SELECT COUNT(*), COALESCE(SUM(EXTRACT(EPOCH FROM (COALESCE(m."endedAt", m."startedAt") - m."startedAt"))), 0)
		FROM "Meeting" m
		JOIN "Workspace" w ON w."id" = m."workspaceId"
		WHERE w."ownerId" = $1
	`, userID).Scan(&meetingsCount, &totalSeconds)

	meetingsLimit := 5
	minutesLimit := 120.0
	switch plan {
	case plans.Pro:
		meetingsLimit = 100
		minutesLimit = 2000
	case plans.Team:
		meetingsLimit = 1000
		minutesLimit = 10000
	}

	return &UsageSummary{
		Plan:          plan,
		MeetingsUsed:  meetingsCount,
		MeetingsLimit: meetingsLimit,
		MinutesUsed:   float64(int((totalSeconds/60.0)*10)) / 10,
		MinutesLimit:  minutesLimit,
	}, nil
}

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
