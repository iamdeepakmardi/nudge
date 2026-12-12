package db

import (
	"database/sql"
	"errors"

	"github.com/motivecho/billing-service/internal/plans"
)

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
	if err := s.db.QueryRow(`
		SELECT COUNT(*), COALESCE(SUM(EXTRACT(EPOCH FROM (COALESCE(m."endedAt", m."startedAt") - m."startedAt"))), 0)
		FROM "Meeting" m
		JOIN "Workspace" w ON w."id" = m."workspaceId"
		WHERE w."ownerId" = $1
		  AND COALESCE(m."startedAt", m."createdAt") >= date_trunc('month', NOW())
	`, userID).Scan(&meetingsCount, &totalSeconds); err != nil {
		return nil, err
	}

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
