# Seed Data Contract: Baseline Environment Dataset

**Feature**: `001-postgres-database-schema`  
**Target File**: `seed.sql`  
**Date**: 2026-09-24  
**Status**: Ratified Contract (Updated with COP Direct Integer Representation)  

---

## 1. Overview & Purpose

The `seed.sql` script provides the canonical baseline environment required for automated testing, developer onboarding, local staging, and production initialization. It satisfies **FR-014** and **User Story 1 Acceptance Scenario 2**.

---

## 2. Dataset Specification

### 2.1 Demo Merchant (`merchants`)
- **Code**: `'tienda-demo'`
- **Name**: `'Tienda Demo S.A.S.'`
- **Contact Email**: `'contacto@tiendademo.co'`
- **Billing Currency**: `'COP'`
- **Cost per Offset COP**: `500` (500 COP direct integer, without multiplying by 100 or using cents)
- **Current Balance COP**: `0`
- **Status**: `'ACTIVE'`
- **Webhook URL**: `'https://webhook.site/treetokens-demo-test'`

### 2.2 Demo API Credentials (`merchant_api_keys`)
- **Merchant Code Reference**: Linked to `'tienda-demo'`
- **API Key**: `'sta_live_demo_key_77a90f12c8b34'`
- **Secret Key Encrypted**: `'vault:v1:aes256gcm:dGVzdF9zZWNyZXRfa2V5X2Zvcl90aWVuZGFfZGVtb19zdGFfdHJlZXRva2Vucw=='` (Valid AES-256 ciphertext representation for development/testing)
- **Expires At**: `NULL` (No expiration for initial test key)
- **Is Active**: `true`

### 2.3 Certified Ecological Projects (`projects`)
Must seed ClimateTrade project `774` (`'REDD+ JIGRANTU Project'`), one row per vintage year. Prices are USD per tCO2 and exclude the ClimateTrade platform fee.

| `vintage_year` | `price_per_ton` | `is_active` |
| :--- | :--- | :--- |
| 2019 | `4.40` | `true` |
| 2020 | `4.95` | `false` |
| 2021 | `5.50` | `false` |
| 2022 | `6.60` | `false` |

- **Is Vintage**: `true`
- **Pending confirmation from ClimateTrade** (placeholders): region `'Por confirmar'`, `min_purchase_kg_co2 = 1`, `available_tons_co2 = 0`. Re-running the seed keeps corrected values.
- Example projects `1050` and `1051` from earlier seeds are deactivated, not deleted.

### 2.4 Administrative Superuser (`users`)
- **Email**: `'admin@savingtheamazon.org'`
- **Role**: `'SUPERADMIN'`
- **Merchant ID**: `NULL` (Platform-wide authority)
- **Is Active**: `true`
- **Password Mechanism**: Encrypted using PostgreSQL `pgcrypto` `crypt('AdminSTA2026!*', gen_salt('bf', 12))`
- **Password Hash Contract**: Must be verifiable with `WHERE password_hash = crypt(:input_password, password_hash)`

---

## 3. Execution Invariant & Currency Rules

- The `seed.sql` script must be idempotent.
- It must employ `ON CONFLICT (code) DO NOTHING` or `ON CONFLICT (email) DO NOTHING` clauses to avoid raising constraint violations if executed multiple times on an existing database instance.
- **Currency Rule (COP)**: All amounts in Colombian Pesos (COP) MUST be stored as integers without decimal fractions or cent multipliers (`cost_per_offset_cop = 500`).
