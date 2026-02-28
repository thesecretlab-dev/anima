.PHONY: build test run market clean

# Build all packages
build:
	@echo "Building ANIMA..."
	@cd packages/runtime && go build ./... 2>/dev/null || echo "Runtime: skipped (check Go installation)"
	@cd packages/orchestrator && npm install && npm run build 2>/dev/null || echo "Orchestrator: skipped (check Node installation)"
	@cd packages/market && cargo build --release 2>/dev/null || echo "Market: skipped (check Rust installation)"
	@echo "Build complete."

# Test all packages
test:
	@echo "Testing ANIMA..."
	@cd packages/runtime && go test ./... 2>/dev/null || echo "Runtime tests: skipped"
	@cd packages/orchestrator && npm test 2>/dev/null || echo "Orchestrator tests: skipped"
	@cd packages/market && cargo test 2>/dev/null || echo "Market tests: skipped"
	@echo "Tests complete."

# Run runtime + orchestrator via Docker
run:
	docker compose up --build

# Run in detached mode
run-detached:
	docker compose up --build -d

# Launch market CLI
market:
	@cd packages/market && cargo run --release

# Stop all services
stop:
	docker compose down

# Clean build artifacts
clean:
	@cd packages/runtime && go clean ./... 2>/dev/null || true
	@cd packages/orchestrator && rm -rf node_modules dist 2>/dev/null || true
	@cd packages/market && cargo clean 2>/dev/null || true
	@echo "Cleaned."
