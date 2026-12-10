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
-- 3. PROYECTOS ECOLÓGICOS CERTIFICADOS EN LA AMAZONÍA (projects)
-- ----------------------------------------------------------------------------

-- Proyecto 1: Gran Resguardo del Vaupés
INSERT INTO projects (
    climatetrade_project_id,
    name,
    description,
    region,
    price_per_ton,
    price_currency,
    is_vintage,
    vintage_year,
    min_purchase_kg_co2,
    available_tons_co2,
    is_active
) VALUES (
    1050,
    'Reserva Indígena Amazonía Viva - Gran Resguardo del Vaupés',
    'Proyecto de conservación comunitaria y enriquecimiento forestal con comunidades indígenas Tatuyo y Cubeo en la cuenca del Río Cuduyarí.',
    'Vaupés, Amazonía Colombiana',
    18.50,
    'USD',
    false,
    NULL,
    1,
    5000.0000,
    true
)
ON CONFLICT (climatetrade_project_id) DO UPDATE
SET name = EXCLUDED.name,
    description = EXCLUDED.description,
    price_per_ton = EXCLUDED.price_per_ton,
    price_currency = EXCLUDED.price_currency,
    is_vintage = EXCLUDED.is_vintage,
    vintage_year = EXCLUDED.vintage_year,
    min_purchase_kg_co2 = EXCLUDED.min_purchase_kg_co2,
    available_tons_co2 = EXCLUDED.available_tons_co2,
    is_active = EXCLUDED.is_active,
    updated_at = clock_timestamp();

-- Proyecto 2: Corredor Biológico Pirá Paraná
INSERT INTO projects (
    climatetrade_project_id,
    name,
    description,
    region,
    price_per_ton,
    price_currency,
    is_vintage,
    vintage_year,
    min_purchase_kg_co2,
    available_tons_co2,
    is_active
) VALUES (
    1051,
    'Corredor Biológico y Cultural Pirá Paraná',
    'Protección de bosque primario tropical y soberanía alimentaria con la Asociación de Capitanes Indígenas del Río Pirá Paraná (ACAIPI).',
    'Amazonas, Colombia',
    22.00,
    'EUR',
    false,
    NULL,
    1,
    3200.5000,
    true
)
ON CONFLICT (climatetrade_project_id) DO UPDATE
SET name = EXCLUDED.name,
    description = EXCLUDED.description,
    price_per_ton = EXCLUDED.price_per_ton,
    price_currency = EXCLUDED.price_currency,
    is_vintage = EXCLUDED.is_vintage,
    vintage_year = EXCLUDED.vintage_year,
    min_purchase_kg_co2 = EXCLUDED.min_purchase_kg_co2,
    available_tons_co2 = EXCLUDED.available_tons_co2,
    is_active = EXCLUDED.is_active,
    updated_at = clock_timestamp();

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
