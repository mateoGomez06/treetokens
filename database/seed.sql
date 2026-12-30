-- ============================================================================
-- PROYECTO: Treetokens (Saving The Amazon & ClimateTrade)
-- COMPONENTE: Script de Datos Semilla e Inicialización (Canonical Seed Dataset)
-- RAMA: 001-postgres-database-schema
-- ARCHIVO: database/seed.sql
-- CONVENCIÓN: COP Pesos Enteros directos (sin centavos)
-- FECHA: 2026-09-24
-- ============================================================================

SET client_encoding = 'UTF8';
SET timezone = 'UTC';

-- ----------------------------------------------------------------------------
-- 1. COMERCIO DEMO INICIAL (merchants)
-- ----------------------------------------------------------------------------
INSERT INTO merchants (
    code,
    name,
    contact_email,
    billing_currency,
    cost_per_offset_cop,
    current_balance_cop,
    status,
    webhook_url
) VALUES (
    'tienda-demo',
    'Tienda Demo S.A.S.',
    'contacto@tiendademo.co',
    'COP',
    500,
    0,
    'ACTIVE',
    'https://webhook.site/treetokens-demo-test'
)
ON CONFLICT (code) DO UPDATE
SET name = EXCLUDED.name,
    contact_email = EXCLUDED.contact_email,
    cost_per_offset_cop = EXCLUDED.cost_per_offset_cop,
    webhook_url = EXCLUDED.webhook_url,
    updated_at = clock_timestamp();

-- ----------------------------------------------------------------------------
-- 2. CREDENCIALES DE AUTENTICACIÓN API HMAC (merchant_api_keys)
-- ----------------------------------------------------------------------------
DO $$
DECLARE
    v_merchant_id UUID;
BEGIN
    SELECT id INTO v_merchant_id FROM merchants WHERE code = 'tienda-demo';

    -- Llave de Producción (Live)
    INSERT INTO merchant_api_keys (
        merchant_id,
        api_key,
        secret_key_encrypted,
        expires_at,
        is_active,
        is_test
    ) VALUES (
        v_merchant_id,
        'sta_live_demo_key_77a90f12c8b34',
        'vault:v1:aes256gcm:dGVzdF9zZWNyZXRfa2V5X2Zvcl90aWVuZGFfZGVtb19zdGFfdHJlZXRva2Vucw==',
        NULL,
        true,
        false
    )
    ON CONFLICT (api_key) DO UPDATE
    SET secret_key_encrypted = EXCLUDED.secret_key_encrypted,
        is_active = EXCLUDED.is_active,
        is_test = EXCLUDED.is_test,
        updated_at = clock_timestamp();

    -- Llave de Pruebas (Sandbox)
    INSERT INTO merchant_api_keys (
        merchant_id,
        api_key,
        secret_key_encrypted,
        expires_at,
        is_active,
        is_test
    ) VALUES (
        v_merchant_id,
        'sta_test_demo_key_44ef8912d1c99',
        'vault:v1:aes256gcm:dGVzdF9zYW5kYm94X3NlY3JldF9mb3JfdGllbmRhX2RlbW9fc3RhX3RyZWV0b2tlbnM=',
        NULL,
        true,
        true
    )
    ON CONFLICT (api_key) DO UPDATE
    SET secret_key_encrypted = EXCLUDED.secret_key_encrypted,
        is_active = EXCLUDED.is_active,
        is_test = EXCLUDED.is_test,
        updated_at = clock_timestamp();
END $$;

-- ----------------------------------------------------------------------------
-- 3. PROYECTO CLIMATETRADE 774 - REDD+ JIGRANTU (projects)
-- ID, años y precios confirmados por ClimateTrade (USD/tCO2, sin comisión de plataforma).
-- Solo 2019 queda activo: es el año que usa la API para las compensaciones nuevas.
-- PENDIENTE DE CONFIRMAR con ClimateTrade: región, compra mínima y toneladas disponibles
-- (se cargan 'Por confirmar', 1 y 0; al re-ejecutar no se sobrescriben los valores ya corregidos).
-- ----------------------------------------------------------------------------
INSERT INTO projects (
    climatetrade_project_id,
    name,
    region,
    price_per_ton,
    price_currency,
    is_vintage,
    vintage_year,
    min_purchase_kg_co2,
    available_tons_co2,
    is_active
) VALUES
    (774, 'REDD+ JIGRANTU Project', 'Por confirmar', 4.40, 'USD', true, 2019, 1, 0, true),
    (774, 'REDD+ JIGRANTU Project', 'Por confirmar', 4.95, 'USD', true, 2020, 1, 0, false),
    (774, 'REDD+ JIGRANTU Project', 'Por confirmar', 5.50, 'USD', true, 2021, 1, 0, false),
    (774, 'REDD+ JIGRANTU Project', 'Por confirmar', 6.60, 'USD', true, 2022, 1, 0, false)
ON CONFLICT (climatetrade_project_id, vintage_year) DO UPDATE
SET name = EXCLUDED.name,
    price_per_ton = EXCLUDED.price_per_ton,
    price_currency = EXCLUDED.price_currency,
    is_vintage = EXCLUDED.is_vintage,
    is_active = EXCLUDED.is_active,
    updated_at = clock_timestamp();

-- Los proyectos de ejemplo de versiones anteriores se desactivan, no se borran:
-- pueden tener compensaciones asociadas (ON DELETE RESTRICT).
UPDATE projects
SET is_active = false
WHERE climatetrade_project_id IN (1050, 1051)
  AND is_active = true;

-- ----------------------------------------------------------------------------
-- 4. USUARIO ADMINISTRADOR INICIAL (users)
-- Contraseña cifrada con algoritmo bcrypt (factor de costo 12) vía pgcrypto
-- Contraseña semilla por defecto: 'AdminSTA2026!*'
-- ----------------------------------------------------------------------------
INSERT INTO users (
    email,
    password_hash,
    role,
    merchant_id,
    is_active
) VALUES (
    'admin@savingtheamazon.org',
    crypt('AdminSTA2026!*', gen_salt('bf', 12)),
    'SUPERADMIN',
    NULL,
    true
)
ON CONFLICT (email) DO UPDATE
SET role = EXCLUDED.role,
    is_active = EXCLUDED.is_active,
    updated_at = clock_timestamp();
