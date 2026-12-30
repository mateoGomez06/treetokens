-- ============================================================================
-- PROYECTO: Treetokens (Saving The Amazon & ClimateTrade)
-- COMPONENTE: PostgreSQL 18 DDL Schema & Persistence Layer
-- RAMA: 001-postgres-database-schema
-- CONSTITUCIÓN: v1.1.0 (Leyes I, II, III, IV y Estándares de Seguridad)
-- FECHA: 2026-09-24
-- ============================================================================

-- Configuración de sesión y codificación
SET client_encoding = 'UTF8';
SET standard_conforming_strings = on;
SET timezone = 'UTC';

-- ----------------------------------------------------------------------------
-- 1. EXTENSIONES DEL SISTEMA
-- Nota: PostgreSQL 18 incorpora uuidv7() de forma nativa en el motor.
-- La extensión pgcrypto se aprovisiona exclusivamente para hashing de contraseñas.
-- ----------------------------------------------------------------------------
CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ----------------------------------------------------------------------------
-- 2. TIPOS ENUMERADOS DE DOMINIO (Domain Enums)
-- ----------------------------------------------------------------------------
DO $$ 
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'merchant_status') THEN
        CREATE TYPE merchant_status AS ENUM ('ACTIVE', 'INACTIVE', 'SUSPENDED');
    END IF;
    
    IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'compensation_status') THEN
        CREATE TYPE compensation_status AS ENUM ('PENDING', 'PROCESSING', 'COMPLETED', 'FAILED');
    END IF;
    
    IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'email_status') THEN
        CREATE TYPE email_status AS ENUM ('PENDING', 'SENT', 'FAILED');
    END IF;
    
    IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'ledger_entry_type') THEN
        CREATE TYPE ledger_entry_type AS ENUM ('DEBIT_OFFSET', 'CREDIT_PAYMENT', 'ADJUSTMENT');
    END IF;
    
    IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'user_role') THEN
        CREATE TYPE user_role AS ENUM ('SUPERADMIN', 'STA_OPERATOR', 'MERCHANT_ADMIN', 'MERCHANT_VIEWER');
    END IF;
END $$;

-- ----------------------------------------------------------------------------
-- 3. FUNCIONES DE DISPARADOR GENERALES
-- ----------------------------------------------------------------------------

-- Función utilitaria para actualización automática de updated_at
CREATE OR REPLACE FUNCTION fn_set_updated_at()
RETURNS TRIGGER AS $$
BEGIN
    NEW.updated_at = clock_timestamp();
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- ----------------------------------------------------------------------------
-- 4. TABLAS DE CATÁLOGO Y CONFIGURACIÓN
-- ----------------------------------------------------------------------------

-- 4.1 Entidad: merchants (Comercios y tiendas aliadas)
-- Regla de moneda: cost_per_offset_cop y current_balance_cop se almacenan como enteros directos en COP
CREATE TABLE IF NOT EXISTS merchants (
    id UUID PRIMARY KEY DEFAULT uuidv7(),
    code VARCHAR(50) UNIQUE NOT NULL,
    name VARCHAR(255) NOT NULL,
    contact_email VARCHAR(255) NOT NULL,
    billing_currency VARCHAR(3) NOT NULL DEFAULT 'COP',
    cost_per_offset_cop BIGINT NOT NULL DEFAULT 500 CHECK (cost_per_offset_cop >= 0),
    current_balance_cop BIGINT NOT NULL DEFAULT 0,
    status merchant_status NOT NULL DEFAULT 'ACTIVE',
    webhook_url TEXT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp()
);

COMMENT ON TABLE merchants IS 'Comercios aliados que integran la API para emitir compensaciones de carbono.';
COMMENT ON COLUMN merchants.cost_per_offset_cop IS 'Tarifa acordada por bono de carbono en pesos colombianos enteros (ej. 500 COP).';
COMMENT ON COLUMN merchants.current_balance_cop IS 'Saldo deudor acumulado a mes vencido en pesos enteros COP. Gobernado exclusivamente por el trigger atómico BEFORE INSERT trg_apply_ledger_entry en merchant_ledger.';

-- 4.2 Entidad: merchant_api_keys (Credenciales criptográficas HMAC)
CREATE TABLE IF NOT EXISTS merchant_api_keys (
    id UUID PRIMARY KEY DEFAULT uuidv7(),
    merchant_id UUID NOT NULL REFERENCES merchants(id) ON DELETE RESTRICT,
    api_key VARCHAR(64) UNIQUE NOT NULL,
    secret_key_encrypted TEXT NOT NULL,
    expires_at TIMESTAMPTZ NULL,
    is_active BOOLEAN NOT NULL DEFAULT true,
    is_test BOOLEAN NOT NULL DEFAULT false,
    created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp()
);

COMMENT ON TABLE merchant_api_keys IS 'Claves públicas y secretos criptográficos cifrados con Cloud KMS para autenticación HMAC-SHA256.';
COMMENT ON COLUMN merchant_api_keys.is_test IS 'Identificador de entorno: false para producción (sta_live_), true para sandbox/pruebas (sta_test_).';

-- 4.3 Entidad: projects (Catálogo de proyectos certificados en la Amazonía)
CREATE TABLE IF NOT EXISTS projects (
    id UUID PRIMARY KEY DEFAULT uuidv7(),
    climatetrade_project_id INTEGER NOT NULL,
    name VARCHAR(255) NOT NULL,
    description TEXT NULL,
    region VARCHAR(100) NOT NULL,
    price_per_ton NUMERIC(10, 2) NOT NULL CHECK (price_per_ton > 0),
    price_currency VARCHAR(3) NOT NULL DEFAULT 'USD' CHECK (price_currency IN ('USD', 'EUR')),
    is_vintage BOOLEAN NOT NULL DEFAULT false,
    vintage_year INTEGER NULL,
    min_purchase_kg_co2 INTEGER NOT NULL DEFAULT 1 CHECK (min_purchase_kg_co2 >= 1),
    available_tons_co2 NUMERIC(12, 4) NOT NULL CHECK (available_tons_co2 >= 0),
    is_active BOOLEAN NOT NULL DEFAULT true,
    created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp()
);

-- Un proyecto vintage tiene una fila por año, cada una con su precio.
-- Se aplica con ALTER para migrar también bases creadas con el UNIQUE anterior de una sola columna.
ALTER TABLE projects DROP CONSTRAINT IF EXISTS projects_climatetrade_project_id_key;
ALTER TABLE projects DROP CONSTRAINT IF EXISTS uq_projects_climatetrade_vintage;
ALTER TABLE projects ADD CONSTRAINT uq_projects_climatetrade_vintage
    UNIQUE NULLS NOT DISTINCT (climatetrade_project_id, vintage_year);
ALTER TABLE projects DROP CONSTRAINT IF EXISTS chk_projects_vintage_year;
ALTER TABLE projects ADD CONSTRAINT chk_projects_vintage_year
    CHECK (is_vintage = (vintage_year IS NOT NULL));

COMMENT ON TABLE projects IS 'Proyectos certificados de mitigación y conservación de carbono en ClimateTrade vinculados a Saving The Amazon.';
COMMENT ON COLUMN projects.climatetrade_project_id IS 'Identificador numérico entero del proyecto en el catálogo oficial de ClimateTrade API v1. Se repite en proyectos vintage: una fila por año.';
COMMENT ON COLUMN projects.price_per_ton IS 'Precio por tonelada de CO2 en la divisa configurada (price_currency), sin la comisión de plataforma que ClimateTrade suma al importe final.';
COMMENT ON COLUMN projects.price_currency IS 'Divisa del precio por tonelada en ClimateTrade (USD o EUR).';
COMMENT ON COLUMN projects.is_vintage IS 'Indica si el proyecto corresponde a un crédito de carbono tipo vintage en ClimateTrade.';
COMMENT ON COLUMN projects.vintage_year IS 'Año vintage del crédito de carbono cuando is_vintage es true (NULL si no aplica).';
COMMENT ON COLUMN projects.min_purchase_kg_co2 IS 'Cantidad mínima de compra en kilogramos de CO2 admitida por el proyecto en ClimateTrade.';

-- 4.4 Entidad: users (Usuarios del panel administrativo y operadores RBAC)
CREATE TABLE IF NOT EXISTS users (
    id UUID PRIMARY KEY DEFAULT uuidv7(),
    email VARCHAR(255) UNIQUE NOT NULL,
    password_hash VARCHAR(255) NOT NULL,
    role user_role NOT NULL DEFAULT 'STA_OPERATOR',
    merchant_id UUID NULL REFERENCES merchants(id) ON DELETE RESTRICT,
    is_active BOOLEAN NOT NULL DEFAULT true,
    created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp()
);

COMMENT ON TABLE users IS 'Cuentas de usuario para gobernanza administrativa RBAC de STA y representantes de comercios.';

-- ----------------------------------------------------------------------------
-- 5. TABLAS TRANSACCIONALES Y PERSISTENCIA
-- ----------------------------------------------------------------------------

-- 5.1 Entidad: compensations (Órdenes de compensación y bonos de carbono)
-- Principio de minimización: No almacena ítems individuales de carrito (Habeas Data & SLA checkout).
CREATE TABLE IF NOT EXISTS compensations (
    id UUID PRIMARY KEY DEFAULT uuidv7(),
    merchant_id UUID NOT NULL REFERENCES merchants(id) ON DELETE RESTRICT,
    external_order_id VARCHAR(100) NOT NULL,
    project_id UUID NOT NULL REFERENCES projects(id) ON DELETE RESTRICT,
    bonos_quantity INTEGER NOT NULL DEFAULT 1 CHECK (bonos_quantity >= 1),
    amount_customer_cop BIGINT NOT NULL CHECK (amount_customer_cop >= 0),
    cost_merchant_cop BIGINT NOT NULL CHECK (cost_merchant_cop >= 0),
    currency VARCHAR(3) NOT NULL DEFAULT 'COP',
    fx_rate NUMERIC(12, 6) NULL,
    kg_co2_offset NUMERIC(12, 4) NULL CHECK (kg_co2_offset IS NULL OR kg_co2_offset > 0),
    status compensation_status NOT NULL DEFAULT 'PENDING',
    email_status email_status NOT NULL DEFAULT 'PENDING',
    customer_email VARCHAR(255) NOT NULL,
    customer_first_name VARCHAR(120) NOT NULL,
    customer_last_name VARCHAR(120) NOT NULL,
    certificate_language VARCHAR(2) NOT NULL DEFAULT 'es' CHECK (certificate_language IN ('es', 'en')),
    payload_hash VARCHAR(64) NOT NULL,
    request_payload JSONB NOT NULL,
    is_test BOOLEAN NOT NULL DEFAULT false,
    climatetrade_tx_id VARCHAR(100) NULL,
    climatetrade_tx_hashes JSONB NULL,
    climatetrade_cost_amount NUMERIC(12, 4) NULL,
    climatetrade_cost_currency VARCHAR(3) NULL,
    certificate_url TEXT NULL,
    brevo_message_id VARCHAR(100) NULL,
    retry_count INTEGER NOT NULL DEFAULT 0 CHECK (retry_count >= 0),
    last_error TEXT NULL,
    published_at TIMESTAMPTZ NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    CONSTRAINT uq_merchant_order UNIQUE (merchant_id, is_test, external_order_id)
);

COMMENT ON TABLE compensations IS 'Registro transaccional de compensaciones por compra e-commerce e integración con ClimateTrade.';
COMMENT ON COLUMN compensations.bonos_quantity IS 'Cantidad de bonos de carbono adquiridos en la orden (entero >= 1).';
COMMENT ON COLUMN compensations.fx_rate IS 'Tasa de cambio aplicada por el Worker asíncrono al emitir el certificado; NULL mientras la orden está en PENDING (Ley III).';
COMMENT ON COLUMN compensations.kg_co2_offset IS 'Kilogramos de CO2 compensados calculados por el Worker asíncrono; NULL mientras la orden está en PENDING (Ley III).';
COMMENT ON COLUMN compensations.customer_first_name IS 'Nombre(s) del cliente final para generación de ticket_data y certificado en ClimateTrade.';
COMMENT ON COLUMN compensations.customer_last_name IS 'Apellido(s) del cliente final para generación de ticket_data y certificado en ClimateTrade.';
COMMENT ON COLUMN compensations.certificate_language IS 'Idioma del certificado oficial emitido por ClimateTrade (es o en).';
COMMENT ON COLUMN compensations.payload_hash IS 'Digest SHA-256 del payload recibido para verificación estricta de idempotencia (200 OK vs 409 Conflict).';
COMMENT ON COLUMN compensations.is_test IS 'Bandera de modo sandbox/pruebas: true indica compensación simulada (sin compra en ClimateTrade ni cargo contable).';
COMMENT ON COLUMN compensations.climatetrade_tx_hashes IS 'Hashes blockchain / trazabilidad devueltos por ClimateTrade al emitir la compensación.';
COMMENT ON COLUMN compensations.climatetrade_cost_amount IS 'Costo real cobrado por ClimateTrade por la emisión del certificado para conciliación financiera.';
COMMENT ON COLUMN compensations.climatetrade_cost_currency IS 'Divisa del costo real reportado por ClimateTrade (ej. USD, EUR).';
COMMENT ON COLUMN compensations.retry_count IS 'Número acumulado de reintentos ejecutados por el Worker asíncrono sobre esta compensación.';
COMMENT ON COLUMN compensations.last_error IS 'Último mensaje o detalle de error registrado durante el procesamiento asíncrono.';
COMMENT ON COLUMN compensations.published_at IS 'Marca temporal UTC en la que la API de Ingesta confirmó la publicación en la cola/Pub/Sub (Patrón Outbox); NULL indica pendiente de re-publicación por reintento o Sweeper.';

-- Control del Worker asíncrono: reserva, reintentos y marca previa a la compra (spec 003).
-- Se aplica con ALTER para migrar también bases creadas antes del Worker.
ALTER TABLE compensations ADD COLUMN IF NOT EXISTS purchase_requested_at TIMESTAMPTZ NULL;
ALTER TABLE compensations ADD COLUMN IF NOT EXISTS step_attempts INTEGER NOT NULL DEFAULT 0 CHECK (step_attempts >= 0);
ALTER TABLE compensations ADD COLUMN IF NOT EXISTS next_attempt_at TIMESTAMPTZ NULL;
ALTER TABLE compensations ADD COLUMN IF NOT EXISTS locked_until TIMESTAMPTZ NULL;

COMMENT ON COLUMN compensations.purchase_requested_at IS 'Marca confirmada antes de llamar a ClimateTrade. Con valor y sin climatetrade_tx_id, el resultado de la compra es incierto y no se puede volver a comprar sin comprobar (Ley II).';
COMMENT ON COLUMN compensations.step_attempts IS 'Intentos del paso actual (compra, certificado o correo). Vuelve a 0 al avanzar de paso.';
COMMENT ON COLUMN compensations.next_attempt_at IS 'Momento desde el que se puede reintentar la orden; NULL indica que se puede procesar ya.';
COMMENT ON COLUMN compensations.locked_until IS 'Reserva temporal de la orden por un proceso del Worker; NULL o vencida indica que está libre.';

-- 5.2 Entidad: merchant_ledger (Libro mayor financiero inmutable con saldo rodante)
CREATE TABLE IF NOT EXISTS merchant_ledger (
    id UUID PRIMARY KEY DEFAULT uuidv7(),
    merchant_id UUID NOT NULL REFERENCES merchants(id) ON DELETE RESTRICT,
    entry_type ledger_entry_type NOT NULL,
    amount_cop BIGINT NOT NULL CHECK (amount_cop > 0),
    currency VARCHAR(3) NOT NULL DEFAULT 'COP',
    resulting_balance_cop BIGINT NOT NULL DEFAULT 0,
    reference_id VARCHAR(100) NOT NULL,
    metadata JSONB NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp()
);

COMMENT ON TABLE merchant_ledger IS 'Libro mayor financiero append-only inmutable. Registra débitos por compensaciones y créditos por pagos de facturas con saldo rodante.';
COMMENT ON COLUMN merchant_ledger.resulting_balance_cop IS 'Saldo deudor resultante acumulado en COP, calculado y sobrescrito atómicamente por el trigger BEFORE INSERT trg_apply_ledger_entry.';

-- 5.3 Entidad: dlq_events (Dead Letter Queue y resiliencia operativa)
CREATE TABLE IF NOT EXISTS dlq_events (
    id UUID PRIMARY KEY DEFAULT uuidv7(),
    merchant_id UUID NULL REFERENCES merchants(id) ON DELETE SET NULL,
    order_id VARCHAR(100) NULL,
    payload_raw JSONB NOT NULL,
    error_code VARCHAR(100) NOT NULL,
    error_stack TEXT NULL,
    retry_count INTEGER NOT NULL DEFAULT 0 CHECK (retry_count >= 0),
    is_resolved BOOLEAN NOT NULL DEFAULT false,
    resolved_at TIMESTAMPTZ NULL,
    resolved_by UUID NULL REFERENCES users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp()
);

COMMENT ON TABLE dlq_events IS 'Repositorio centralizado de contingencia para eventos fallidos tras agotar reintentos automáticos.';

-- 5.4 Panel administrativo: sesiones, enlaces de contraseña y registro de cambios (spec 004)
ALTER TABLE users ADD COLUMN IF NOT EXISTS failed_login_count INTEGER NOT NULL DEFAULT 0 CHECK (failed_login_count >= 0);
ALTER TABLE users ADD COLUMN IF NOT EXISTS locked_until TIMESTAMPTZ NULL;
ALTER TABLE dlq_events ADD COLUMN IF NOT EXISTS resolution_note TEXT NULL;

COMMENT ON COLUMN users.failed_login_count IS 'Contraseñas equivocadas seguidas. Vuelve a 0 al entrar o al cambiar la contraseña.';
COMMENT ON COLUMN users.locked_until IS 'Fin del bloqueo por intentos fallidos; NULL indica que la cuenta no está bloqueada.';
COMMENT ON COLUMN dlq_events.resolution_note IS 'Motivo del cierre manual. Con valor, el evento se cerró sin reprocesar la orden.';

CREATE TABLE IF NOT EXISTS user_sessions (
    token_hash VARCHAR(64) PRIMARY KEY,
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    last_seen_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    expires_at TIMESTAMPTZ NOT NULL
);

COMMENT ON TABLE user_sessions IS 'Sesiones abiertas del panel administrativo.';
COMMENT ON COLUMN user_sessions.token_hash IS 'SHA-256 del identificador que guarda la cookie. El identificador nunca se almacena.';

CREATE TABLE IF NOT EXISTS user_access_tokens (
    token_hash VARCHAR(64) PRIMARY KEY,
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    expires_at TIMESTAMPTZ NOT NULL,
    used_at TIMESTAMPTZ NULL
);

COMMENT ON TABLE user_access_tokens IS 'Enlaces de un solo uso para crear o recuperar la contraseña del panel.';
COMMENT ON COLUMN user_access_tokens.token_hash IS 'SHA-256 del código del enlace. El código nunca se almacena.';

CREATE TABLE IF NOT EXISTS admin_audit_log (
    id UUID PRIMARY KEY DEFAULT uuidv7(),
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    action VARCHAR(60) NOT NULL,
    entity_type VARCHAR(40) NOT NULL,
    entity_id UUID NOT NULL,
    changes JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp()
);

COMMENT ON TABLE admin_audit_log IS 'Registro append-only de los cambios hechos desde el panel: quién, qué y cuándo.';
COMMENT ON COLUMN admin_audit_log.changes IS 'Valores anterior y nuevo. Nunca contiene secretos, contraseñas ni datos de compradores.';

-- ----------------------------------------------------------------------------
-- 6. DISPARADORES DE INTEGRIDAD Y REGLAS CONSTITUCIONALES
-- ----------------------------------------------------------------------------

-- 6.1 Disparador Constitucional: Inmutabilidad Absoluta del Libro Mayor (Ley I)
CREATE OR REPLACE FUNCTION fn_protect_immutable_ledger()
RETURNS TRIGGER AS $$
BEGIN
    RAISE EXCEPTION 'Financial Ledger Violation: UPDATE and DELETE operations on merchant_ledger are strictly prohibited by Constitutional Law I.'
        USING ERRCODE = 'integrity_constraint_violation';
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_immutable_merchant_ledger ON merchant_ledger;
CREATE TRIGGER trg_immutable_merchant_ledger
    BEFORE UPDATE OR DELETE ON merchant_ledger
    FOR EACH ROW
    EXECUTE FUNCTION fn_protect_immutable_ledger();

-- 6.2 Disparador Constitucional: Serialización Atómica y Cálculo de Saldo Rodante (Ley I)
CREATE OR REPLACE FUNCTION fn_apply_ledger_entry()
RETURNS TRIGGER AS $$
DECLARE
    v_current_balance BIGINT;
    v_delta BIGINT;
BEGIN
    -- Bloqueo pesimista a nivel de fila para serializar movimientos concurrentes del mismo comercio
    SELECT current_balance_cop
    INTO v_current_balance
    FROM merchants
    WHERE id = NEW.merchant_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Merchant % not found while applying ledger entry.', NEW.merchant_id
            USING ERRCODE = 'foreign_key_violation';
    END IF;

    -- Determinación del signo del movimiento según entry_type y metadata.direction
    IF NEW.entry_type = 'DEBIT_OFFSET' THEN
        v_delta := NEW.amount_cop;
    ELSIF NEW.entry_type = 'CREDIT_PAYMENT' THEN
        v_delta := -NEW.amount_cop;
    ELSIF NEW.entry_type = 'ADJUSTMENT' THEN
        IF COALESCE(NEW.metadata->>'direction', 'DEBIT') = 'CREDIT' THEN
            v_delta := -NEW.amount_cop;
        ELSE
            v_delta := NEW.amount_cop;
        END IF;
    ELSE
        RAISE EXCEPTION 'Unsupported ledger_entry_type: %', NEW.entry_type;
    END IF;

    -- Cálculo atómico del saldo resultante (sobrescribe cualquier valor desactualizado enviado por la app)
    NEW.resulting_balance_cop := v_current_balance + v_delta;

    -- Sincronización inmediata en merchants dentro de la misma transacción bloqueada
    UPDATE merchants
    SET current_balance_cop = NEW.resulting_balance_cop,
        updated_at = clock_timestamp()
    WHERE id = NEW.merchant_id;

    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_sync_merchant_balance ON merchant_ledger;
DROP FUNCTION IF EXISTS fn_sync_merchant_balance();
DROP TRIGGER IF EXISTS trg_apply_ledger_entry ON merchant_ledger;
CREATE TRIGGER trg_apply_ledger_entry
    BEFORE INSERT ON merchant_ledger
    FOR EACH ROW
    EXECUTE FUNCTION fn_apply_ledger_entry();

-- 6.3 Disparadores de Marca de Tiempo Automática (updated_at)
DROP TRIGGER IF EXISTS trg_set_updated_at_merchants ON merchants;
CREATE TRIGGER trg_set_updated_at_merchants
    BEFORE UPDATE ON merchants
    FOR EACH ROW
    EXECUTE FUNCTION fn_set_updated_at();

DROP TRIGGER IF EXISTS trg_set_updated_at_api_keys ON merchant_api_keys;
CREATE TRIGGER trg_set_updated_at_api_keys
    BEFORE UPDATE ON merchant_api_keys
    FOR EACH ROW
    EXECUTE FUNCTION fn_set_updated_at();

DROP TRIGGER IF EXISTS trg_set_updated_at_projects ON projects;
CREATE TRIGGER trg_set_updated_at_projects
    BEFORE UPDATE ON projects
    FOR EACH ROW
    EXECUTE FUNCTION fn_set_updated_at();

DROP TRIGGER IF EXISTS trg_set_updated_at_users ON users;
CREATE TRIGGER trg_set_updated_at_users
    BEFORE UPDATE ON users
    FOR EACH ROW
    EXECUTE FUNCTION fn_set_updated_at();

DROP TRIGGER IF EXISTS trg_set_updated_at_compensations ON compensations;
CREATE TRIGGER trg_set_updated_at_compensations
    BEFORE UPDATE ON compensations
    FOR EACH ROW
    EXECUTE FUNCTION fn_set_updated_at();

DROP TRIGGER IF EXISTS trg_set_updated_at_dlq ON dlq_events;
CREATE TRIGGER trg_set_updated_at_dlq
    BEFORE UPDATE ON dlq_events
    FOR EACH ROW
    EXECUTE FUNCTION fn_set_updated_at();

-- 6.4 Disparador de Inmutabilidad del Registro de Cambios del Panel (spec 004)
CREATE OR REPLACE FUNCTION fn_protect_admin_audit_log()
RETURNS TRIGGER AS $$
BEGIN
    RAISE EXCEPTION 'UPDATE and DELETE operations on admin_audit_log are not allowed.'
        USING ERRCODE = 'integrity_constraint_violation';
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_immutable_admin_audit_log ON admin_audit_log;
CREATE TRIGGER trg_immutable_admin_audit_log
    BEFORE UPDATE OR DELETE ON admin_audit_log
    FOR EACH ROW
    EXECUTE FUNCTION fn_protect_admin_audit_log();

-- ----------------------------------------------------------------------------
-- 7. ÍNDICES DE ALTO RENDIMIENTO
-- ----------------------------------------------------------------------------

-- Índices en merchants
CREATE INDEX IF NOT EXISTS idx_merchants_code ON merchants(code);
CREATE INDEX IF NOT EXISTS idx_merchants_status ON merchants(status);

-- Índice para autenticación HMAC rápida en Gateway (< 2ms) considerando el entorno test/live
CREATE INDEX IF NOT EXISTS idx_merchant_api_keys_lookup ON merchant_api_keys(api_key, is_active, is_test);

-- Índices en projects
CREATE INDEX IF NOT EXISTS idx_projects_climatetrade ON projects(climatetrade_project_id);

-- Índices en compensations (Idempotencia sandbox-safe, entorno sandbox y consultas operacionales)
CREATE INDEX IF NOT EXISTS idx_compensations_idempotency ON compensations(merchant_id, is_test, external_order_id);
CREATE INDEX IF NOT EXISTS idx_compensations_merchant_created ON compensations(merchant_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_compensations_merchant_test ON compensations(merchant_id, is_test, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_compensations_status ON compensations(status);
CREATE INDEX IF NOT EXISTS idx_compensations_payload_hash ON compensations(payload_hash);
CREATE INDEX IF NOT EXISTS idx_compensations_unpublished
    ON compensations (created_at ASC)
    WHERE status = 'PENDING' AND published_at IS NULL;

-- Órdenes que el barrido del Worker puede tomar: pendientes, con reintento vencido o sin correo enviado
CREATE INDEX IF NOT EXISTS idx_compensations_worker_due
    ON compensations (next_attempt_at, created_at)
    WHERE status IN ('PENDING', 'PROCESSING')
       OR (status = 'COMPLETED' AND email_status = 'PENDING' AND is_test = false);

-- Índices en libro mayor: línea de tiempo (< 10ms) y blindaje anti-doble cobro por orden
CREATE INDEX IF NOT EXISTS idx_merchant_ledger_timeline ON merchant_ledger(merchant_id, created_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS uq_ledger_debit_per_order
    ON merchant_ledger (merchant_id, reference_id)
    WHERE entry_type = 'DEBIT_OFFSET';

-- Índices en dlq_events para consultas operacionales de resolución
CREATE INDEX IF NOT EXISTS idx_dlq_events_unresolved ON dlq_events(is_resolved, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_dlq_events_order ON dlq_events((payload_raw->>'compensation_id'), created_at DESC);

-- Índices en users para autenticación
CREATE INDEX IF NOT EXISTS idx_users_email ON users(email);

-- Índices del panel administrativo (spec 004)
CREATE INDEX IF NOT EXISTS idx_user_sessions_user ON user_sessions(user_id);
CREATE INDEX IF NOT EXISTS idx_user_access_tokens_user ON user_access_tokens(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_admin_audit_log_entity ON admin_audit_log(entity_type, entity_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_ledger_recent ON merchant_ledger(created_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS idx_compensations_recent ON compensations(is_test, created_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS idx_compensations_order_prefix ON compensations(external_order_id text_pattern_ops);
CREATE INDEX IF NOT EXISTS idx_compensations_tx_prefix
    ON compensations(climatetrade_tx_id text_pattern_ops)
    WHERE climatetrade_tx_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_compensations_email ON compensations(lower(customer_email));

-- Un pago o ajuste no se puede registrar dos veces con la misma referencia (Ley I)
CREATE UNIQUE INDEX IF NOT EXISTS uq_ledger_reference
    ON merchant_ledger (merchant_id, entry_type, upper(btrim(reference_id)))
    WHERE entry_type IN ('CREDIT_PAYMENT', 'ADJUSTMENT');

-- ----------------------------------------------------------------------------
-- 8. VISTAS DE CONCILIACIÓN Y AUDITORÍA CONTABLE
-- ----------------------------------------------------------------------------

-- Vista de auditoría: Compara el saldo en caché de merchants contra la sumatoria acumulada de movimientos del ledger
CREATE OR REPLACE VIEW v_merchant_balance_audit AS
SELECT 
    m.id AS merchant_id,
    m.code AS merchant_code,
    m.name AS merchant_name,
    m.current_balance_cop AS cached_balance_cop,
    COALESCE(SUM(
        CASE 
            WHEN l.entry_type = 'DEBIT_OFFSET' THEN l.amount_cop
            WHEN l.entry_type = 'CREDIT_PAYMENT' THEN -l.amount_cop
            WHEN l.entry_type = 'ADJUSTMENT' THEN
                CASE
                    WHEN COALESCE(l.metadata->>'direction', 'DEBIT') = 'CREDIT' THEN -l.amount_cop
                    ELSE l.amount_cop
                END
            ELSE 0
        END
    ), 0) AS calculated_balance_cop,
    (m.current_balance_cop - COALESCE(SUM(
        CASE 
            WHEN l.entry_type = 'DEBIT_OFFSET' THEN l.amount_cop
            WHEN l.entry_type = 'CREDIT_PAYMENT' THEN -l.amount_cop
            WHEN l.entry_type = 'ADJUSTMENT' THEN
                CASE
                    WHEN COALESCE(l.metadata->>'direction', 'DEBIT') = 'CREDIT' THEN -l.amount_cop
                    ELSE l.amount_cop
                END
            ELSE 0
        END
    ), 0)) AS discrepancy_cop
FROM merchants m
LEFT JOIN merchant_ledger l ON m.id = l.merchant_id
GROUP BY m.id, m.code, m.name, m.current_balance_cop;

COMMENT ON VIEW v_merchant_balance_audit IS 'Auditoría automática de balance: discrepancy_cop debe ser 0 en todo momento.';

-- Vista de resumen para operadores de contingencia en DLQ
CREATE OR REPLACE VIEW v_dlq_summary AS
SELECT 
    error_code,
    COUNT(*) AS total_events,
    COUNT(*) FILTER (WHERE is_resolved = false) AS pending_unresolved,
    COUNT(*) FILTER (WHERE is_resolved = true) AS resolved_count,
    MIN(created_at) AS oldest_pending_event,
    MAX(created_at) AS newest_event
FROM dlq_events
GROUP BY error_code;

COMMENT ON VIEW v_dlq_summary IS 'Resumen operativo de incidencias y estado de resolución en Dead Letter Queue.';
