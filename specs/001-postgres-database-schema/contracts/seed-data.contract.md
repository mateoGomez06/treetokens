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
Must seed two verified Saving The Amazon conservation projects:

#### Project 1: Reserva Indígena Amazonía Viva (Vaupés)
- **ClimateTrade External ID**: `'CT-PRJ-AMZ-001'`
- **Name**: `'Reserva Indígena Amazonía Viva - Gran Resguardo del Vaupés'`
- **Description**: `'Proyecto de conservación comunitaria y enriquecimiento forestal con comunidades indígenas Tatuyo y Cubeo en la cuenca del Río Cuduyarí.'`
- **Region**: `'Vaupés, Amazonía Colombiana'`
- **Price per Ton EUR**: `18.50` (Decimal precision NUMERIC(10,2))
- **Available Tons CO2**: `5000.0000` (Decimal precision NUMERIC(12,4))
- **Is Active**: `true`

#### Project 2: Corredor Biológico Pirá Paraná (Amazonas)
- **ClimateTrade External ID**: `'CT-PRJ-AMZ-002'`
- **Name**: `'Corredor Biológico y Cultural Pirá Paraná'`
- **Description**: `'Protección de bosque primario tropical y soberanía alimentaria con la Asociación de Capitanes Indígenas del Río Pirá Paraná (ACAIPI).'`
- **Region**: `'Amazonas, Colombia'`
- **Price per Ton EUR**: `22.00`
- **Available Tons CO2**: `3200.5000`
- **Is Active**: `true`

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
