.PHONY: help lint typecheck test test-unit test-web up-phase0 up-replay down logs smoke

help:
	@echo "orchard_uav_sim targets:"
	@echo "  make lint        Run ruff linter and format check"
	@echo "  make typecheck   Run mypy static type check"
	@echo "  make test        Run all pytest suites"
	@echo "  make test-unit   Run fast unit tests only"
	@echo "  make test-web    Run frontend Vitest unit test suite"
	@echo "  make up-phase0   Build and start Phase 0 stack (sim_core + api + web)"
	@echo "  make up-replay   Start zero-MuJoCo replay stack (api + web)"
	@echo "  make down        Stop all compose services"
	@echo "  make logs        Follow Phase 0 container logs"

lint:
	uv run ruff check services tests

typecheck:
	uv run mypy services/sim_core services/api

test-unit:
	uv run pytest tests/unit

test:
	uv run pytest

test-web:
	cd services/web && npm test

up-phase0:
	docker compose --profile phase0 up --build -d

up-replay:
	docker compose --profile replay up --build -d

down:
	docker compose --profile phase0 --profile replay down

logs:
	docker compose --profile phase0 logs -f

smoke:
	uv run python scripts/smoke_test_phase0.py
