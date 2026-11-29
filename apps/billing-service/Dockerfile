# syntax=docker/dockerfile:1
FROM golang:alpine AS builder
ENV GOTOOLCHAIN=auto
WORKDIR /app

COPY go.mod go.sum ./
RUN go mod download

COPY . .
RUN CGO_ENABLED=0 GOOS=linux go build -ldflags="-s -w" -o /billing-service .

FROM alpine:3.21 AS runner
RUN apk add --no-cache ca-certificates && adduser -D -u 1001 appuser
WORKDIR /app

COPY --from=builder /billing-service ./billing-service

USER appuser
ENV PORT=4002
EXPOSE 4002
CMD ["./billing-service"]
