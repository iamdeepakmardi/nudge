package db

import (
	"database/sql"
	"errors"
	"time"

	"github.com/motivecho/billing-service/internal/plans"
)

var ErrUserNotFound = errors.New("user not found")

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
		SELECT "id", "userId", "dodoCustomerId", "plan"::text, "status", "cancelAtPeriodEnd", "currentPeriodEnd", "updatedAt"
		FROM "Subscription"
		WHERE "userId" = $1
	`, userID).Scan(
		&sub.ID,
		&sub.UserID,
		&sub.DodoCustomerID,
		&sub.Plan,
		&sub.Status,
		&sub.CancelAtPeriodEnd,
		&sub.CurrentPeriodEnd,
		&sub.UpdatedAt,
	)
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

	if plan == plans.Pro || plan == plans.Team {
		amount := 1900
		if plan == plans.Team {
			amount = 4900
		}
		if _, err := tx.Exec(`
			INSERT INTO "Invoice" ("id", "userId", "subscriptionId", "amountCents", "currency", "status", "description", "createdAt")
			VALUES (gen_random_uuid()::text, $1, $2, $3, 'USD', 'paid', $4, NOW())
		`, userID, sub.ID, amount, "Motivecho "+plan+" subscription"); err != nil {
			return nil, err
		}
	}

	if err := tx.Commit(); err != nil {
		return nil, err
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

	if _, err := tx.Exec(`
		UPDATE "Subscription"
		SET "plan" = 'free'::"Plan", "status" = 'cancelled', "cancelAtPeriodEnd" = true, "updatedAt" = NOW()
		WHERE "userId" = $1
	`, userID); err != nil {
		return nil, err
	}

	if err := tx.Commit(); err != nil {
		return nil, err
	}
	return s.GetBilling(userID)
}
