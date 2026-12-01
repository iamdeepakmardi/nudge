package db

import "time"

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
