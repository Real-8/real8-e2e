# SPDX-FileCopyrightText: Copyright Logically Magic Inc. <hello@logicallymagic.com>
# SPDX-FileCopyrightText: Copyright Hamid Jahanzad <Hamid@Jahanzad.com>
# SPDX-FileCopyrightText: Copyright Contributors to the Real8:E2E
# SPDX-License-Identifier: Apache-2.0

# Makefile - real8-e2e (Playwright suite). UI only through the browser and the
# BFF proxy; never direct SQL or direct backend calls.

SHELL := /bin/bash

.PHONY: help install lint guards test operator pages contract accounts mls listings valuation floorplan geo app refusals tenancy report clean

help: ## Show this help
	@echo "real8-e2e (Playwright e2e)"
	@grep -E '^[a-z-]+:.*?## .*$$' $(MAKEFILE_LIST) | awk 'BEGIN {FS = ":.*?## "}; {printf "  \033[36m%-12s\033[0m %s\n", $$1, $$2}'

install: ## Install dependencies and the Chromium browser
	@npm install
	@npx playwright install chromium

lint: ## Type check (tsc --noEmit)
	@npm run lint

guards: ## Integrity guards: no backdoor, every scenario explains itself
	@npm run guards

test: guards ## Run the whole suite
	@npm test

operator: ## Run the operator console journeys
	@npm run test:operator

pages: ## Run the SDUI page coverage walk
	@npm run test:pages

contract: ## Assert the page manifest matches the service-published definitions
	@npm run test:contract

accounts: ## Run the accounts operator journeys
	@npm run test:accounts

mls: ## Run the MLS operator journeys
	@npm run test:mls

listings: ## Run the listings operator journeys
	@npm run test:listings

valuation: ## Run the valuation operator journeys
	@npm run test:valuation

floorplan: ## Run the floorplan operator journeys
	@npm run test:floorplan

geo: ## Run the geo operator journeys
	@npm run test:geo

app: ## Run the product app journeys
	@npm run test:app

refusals: ## Run the refusal boundary journeys
	@npm run test:refusals

tenancy: ## Run the tenant boundary and genericity journeys
	@npm run test:tenancy

report: ## Open the last HTML report
	@npx playwright show-report

clean: ## Remove generated output
	@rm -rf playwright-report test-results distribution .tmp node_modules
