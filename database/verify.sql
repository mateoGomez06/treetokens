-- ============================================================================
-- PROYECTO: Treetokens (Saving The Amazon & ClimateTrade)
-- COMPONENTE: Suite Automatizada de Pruebas y Verificación de Integridad
-- RAMA: 001-postgres-database-schema
-- ARCHIVO: database/verify.sql
-- MOTOR: PostgreSQL 18
-- FECHA: 2026-09-24
-- ============================================================================

\set ON_ERROR_STOP on
SET client_encoding = 'UTF8';
SET timezone = 'UTC';

-- Toda la suite corre en una transacción que se revierte al final.
BEGIN;

DO $$
BEGIN
    RAISE NOTICE '============================================================';
    RAISE NOTICE 'INICIANDO SUITE DE PRUEBAS AUTOMATIZADAS - TREETOKENS POSTGRESQL 18';
    RAISE NOTICE '============================================================';
END $$;

-- ----------------------------------------------------------------------------
-- TEST 1: VERIFICACIÓN DE EXTENSIONES Y TABLAS (US-1 / SC-001)
-- ----------------------------------------------------------------------------
DO $$
DECLARE
    v_ext_count INT;
    v_table_count INT;
    v_items_table_count INT;
BEGIN
    -- Verificar extensión pgcrypto
    SELECT COUNT(*) INTO v_ext_count FROM pg_extension WHERE extname = 'pgcrypto';
    IF v_ext_count != 1 THEN
        RAISE EXCEPTION 'TEST 1 FALLIDO: La extensión pgcrypto no está aprovisionada.';
    END IF;

    -- Verificar cantidad exacta de tablas (deben ser exactamente 7, sin compensation_items)
    SELECT COUNT(*) INTO v_table_count 
    FROM information_schema.tables 
    WHERE table_schema = 'public' 
      AND table_name IN ('merchants', 'merchant_api_keys', 'projects', 'users', 'compensations', 'merchant_ledger', 'dlq_events');

    IF v_table_count != 7 THEN
        RAISE EXCEPTION 'TEST 1 FALLIDO: Se esperaban 7 tablas de dominio, se encontraron %', v_table_count;
    END IF;

    -- Verificar que compensation_items NO exista (Principio de privacidad y minimización)
    SELECT COUNT(*) INTO v_items_table_count
    FROM information_schema.tables 
    WHERE table_schema = 'public' AND table_name = 'compensation_items';

    IF v_items_table_count > 0 THEN
        RAISE EXCEPTION 'TEST 1 FALLIDO: La tabla compensation_items no debe existir en el esquema.';
    END IF;

    RAISE NOTICE '✓ TEST 1 EXITOSO: 7 tablas principales y extensión pgcrypto verificadas (sin compensation_items).';
END $$;

-- ----------------------------------------------------------------------------
-- TEST 2: VERIFICACIÓN DE TIPOS ENUMERADOS DE DOMINIO (FR-002)
-- ----------------------------------------------------------------------------
DO $$
DECLARE
    v_enum_count INT;
BEGIN
    SELECT COUNT(*) INTO v_enum_count 
    FROM pg_type 
    WHERE typname IN ('merchant_status', 'compensation_status', 'email_status', 'ledger_entry_type', 'user_role');

    IF v_enum_count != 5 THEN
        RAISE EXCEPTION 'TEST 2 FALLIDO: Se esperaban 5 tipos ENUM de dominio, se encontraron %', v_enum_count;
    END IF;

    RAISE NOTICE '✓ TEST 2 EXITOSO: 5 tipos enumerados canónicos verificados.';
END $$;

-- ----------------------------------------------------------------------------
-- TEST 3: VERIFICACIÓN DEL CATÁLOGO DE DATOS SEMILLA (US-1 / FR-014)
-- ----------------------------------------------------------------------------
DO $$
DECLARE
    v_merchant RECORD;
    v_key_count INT;
    v_project_count INT;
    v_admin_count INT;
BEGIN
    -- Verificar merchant tienda-demo
    SELECT * INTO v_merchant FROM merchants WHERE code = 'tienda-demo';
    IF NOT FOUND THEN
        RAISE EXCEPTION 'TEST 3 FALLIDO: Comercio tienda-demo no encontrado en seed data.';
    END IF;

    IF v_merchant.cost_per_offset_cop != 500 THEN
        RAISE EXCEPTION 'TEST 3 FALLIDO: Tarifa por bono esperada 500 COP, valor actual %', v_merchant.cost_per_offset_cop;
    END IF;

    IF v_merchant.billing_currency != 'COP' THEN
        RAISE EXCEPTION 'TEST 3 FALLIDO: Divisa esperada COP, valor actual %', v_merchant.billing_currency;
    END IF;

    -- Verificar API Keys asociadas (Doble Llave: Live y Sandbox)
    SELECT COUNT(*) INTO v_key_count FROM merchant_api_keys WHERE merchant_id = v_merchant.id AND is_active = true AND is_test = false;
    IF v_key_count < 1 THEN
        RAISE EXCEPTION 'TEST 3 FALLIDO: No se encontró API Key activa Live para tienda-demo.';
    END IF;

    SELECT COUNT(*) INTO v_key_count FROM merchant_api_keys WHERE merchant_id = v_merchant.id AND is_active = true AND is_test = true;
    IF v_key_count < 1 THEN
        RAISE EXCEPTION 'TEST 3 FALLIDO: No se encontró API Key activa Sandbox para tienda-demo.';
    END IF;

    -- Verificar proyecto ClimateTrade 774: una fila por año con su precio confirmado
    SELECT COUNT(*) INTO v_project_count
    FROM projects
    WHERE climatetrade_project_id = 774
      AND is_vintage = true
      AND price_currency = 'USD'
      AND (vintage_year, price_per_ton) IN ((2019, 4.40), (2020, 4.95), (2021, 5.50), (2022, 6.60));
    IF v_project_count != 4 THEN
        RAISE EXCEPTION 'TEST 3 FALLIDO: Se esperaban 4 años (2019-2022) del proyecto ClimateTrade 774 con su precio, encontrados %', v_project_count;
    END IF;

    -- Solo 774/2019 puede estar activo: es el que la API asigna a las compensaciones nuevas
    SELECT COUNT(*) INTO v_project_count
    FROM projects
    WHERE is_active = true
      AND (climatetrade_project_id, vintage_year) IS DISTINCT FROM (774, 2019);
    IF v_project_count != 0 OR NOT EXISTS (
        SELECT 1 FROM projects WHERE climatetrade_project_id = 774 AND vintage_year = 2019 AND is_active = true
    ) THEN
        RAISE EXCEPTION 'TEST 3 FALLIDO: El único proyecto activo debe ser ClimateTrade 774 año 2019.';
    END IF;

    -- Verificar usuario superadmin
    SELECT COUNT(*) INTO v_admin_count FROM users WHERE email = 'admin@savingtheamazon.org' AND role = 'SUPERADMIN';
    IF v_admin_count != 1 THEN
        RAISE EXCEPTION 'TEST 3 FALLIDO: Usuario superadministrador inicial no encontrado.';
    END IF;

    RAISE NOTICE '✓ TEST 3 EXITOSO: Datos semilla verificados (tarifa COP entera, llaves Live/Sandbox y proyecto ClimateTrade 774 activo en 2019).';
END $$;

-- ----------------------------------------------------------------------------
-- TEST 4: IDEMPOTENCIA SANDBOX-SAFE Y DESACOPLAMIENTO PENDING (US-2 / SC-003 / LEY III)
-- ----------------------------------------------------------------------------
DO $$
DECLARE
    v_merchant_id UUID;
    v_project_id UUID;
    v_test_order_id VARCHAR := 'ORD-VERIFY-IDEMPOTENCY-' || substring(gen_random_uuid()::text, 1, 8);
    v_live_comp RECORD;
    v_published_at TIMESTAMPTZ;
    v_sandbox_id UUID;
    v_live_dup_rejected BOOLEAN := false;
    v_sandbox_dup_rejected BOOLEAN := false;
BEGIN
    SELECT id INTO v_merchant_id FROM merchants WHERE code = 'tienda-demo';
    SELECT id INTO v_project_id FROM projects WHERE climatetrade_project_id = 774 AND vintage_year = 2019;

    -- (1) Inserción inicial en Producción (is_test = false) en estado PENDING con fx_rate = NULL y kg_co2_offset = NULL
    INSERT INTO compensations (
        merchant_id, external_order_id, project_id, bonos_quantity,
        amount_customer_cop, cost_merchant_cop, fx_rate, kg_co2_offset,
        status, customer_email, customer_first_name, customer_last_name,
        certificate_language, payload_hash, request_payload, is_test
    ) VALUES (
        v_merchant_id, v_test_order_id, v_project_id, 3,
        1500, 1500, NULL, NULL,
        'PENDING', 'test_buyer@treetokens.org', 'María', 'Gómez',
        'es', 'sample_hash_sha256_001', '{"order": "test", "env": "live"}'::jsonb, false
    ) RETURNING * INTO v_live_comp;

    IF v_live_comp.fx_rate IS NOT NULL OR v_live_comp.kg_co2_offset IS NOT NULL THEN
        RAISE EXCEPTION 'TEST 4 FALLIDO: La orden PENDING debe permitir fx_rate = NULL y kg_co2_offset = NULL (Ley III).';
    END IF;

    IF v_live_comp.bonos_quantity != 3 OR v_live_comp.certificate_language != 'es' OR v_live_comp.retry_count != 0 THEN
        RAISE EXCEPTION 'TEST 4 FALLIDO: Columnas de ticket_data / bonos / reintentos no coinciden con los valores esperados.';
    END IF;

    -- (1b) Patrón Outbox: la orden PENDING debe nacer con published_at IS NULL y permitir confirmación posterior
    IF v_live_comp.published_at IS NOT NULL THEN
        RAISE EXCEPTION 'TEST 4 FALLIDO: La orden PENDING recién insertada debe nacer con published_at IS NULL (Patrón Outbox).';
    END IF;

    UPDATE compensations
    SET published_at = clock_timestamp()
    WHERE id = v_live_comp.id
    RETURNING published_at INTO v_published_at;

    IF v_published_at IS NULL THEN
        RAISE EXCEPTION 'TEST 4 FALLIDO: No se pudo actualizar published_at tras confirmar publicación en cola/Pub/Sub.';
    END IF;

    -- (2a) Coexistencia Sandbox-Safe: el MISMO external_order_id SÍ debe permitirse en Sandbox (is_test = true)
    INSERT INTO compensations (
        merchant_id, external_order_id, project_id, bonos_quantity,
        amount_customer_cop, cost_merchant_cop, fx_rate, kg_co2_offset,
        status, customer_email, customer_first_name, customer_last_name,
        certificate_language, payload_hash, request_payload, is_test
    ) VALUES (
        v_merchant_id, v_test_order_id, v_project_id, 1,
        500, 500, NULL, NULL,
        'PENDING', 'sandbox_buyer@treetokens.org', 'Carlos', 'Pérez',
        'en', 'sample_hash_sha256_sandbox_001', '{"order": "test", "env": "sandbox"}'::jsonb, true
    ) RETURNING id INTO v_sandbox_id;

    IF v_sandbox_id IS NULL THEN
        RAISE EXCEPTION 'TEST 4 FALLIDO: No se pudo coexistir el mismo external_order_id entre Producción y Sandbox.';
    END IF;

    -- (2b) Colisión dentro del MISMO entorno Producción (is_test = false) -> debe rechazarse con unique_violation
    BEGIN
        INSERT INTO compensations (
            merchant_id, external_order_id, project_id, bonos_quantity,
            amount_customer_cop, cost_merchant_cop, fx_rate, kg_co2_offset,
            customer_email, customer_first_name, customer_last_name,
            certificate_language, payload_hash, request_payload, is_test
        ) VALUES (
            v_merchant_id, v_test_order_id, v_project_id, 3,
            1500, 1500, NULL, NULL,
            'test_buyer@treetokens.org', 'María', 'Gómez',
            'es', 'sample_hash_sha256_001', '{"order": "test", "env": "live"}'::jsonb, false
        );
    EXCEPTION WHEN unique_violation THEN
        v_live_dup_rejected := true;
    END;

    IF NOT v_live_dup_rejected THEN
        RAISE EXCEPTION 'TEST 4 FALLIDO: El motor permitió insertar una orden duplicada en Producción violando uq_merchant_order.';
    END IF;

    -- (2c) Colisión dentro del MISMO entorno Sandbox (is_test = true) -> debe rechazarse con unique_violation
    BEGIN
        INSERT INTO compensations (
            merchant_id, external_order_id, project_id, bonos_quantity,
            amount_customer_cop, cost_merchant_cop, fx_rate, kg_co2_offset,
            customer_email, customer_first_name, customer_last_name,
            certificate_language, payload_hash, request_payload, is_test
        ) VALUES (
            v_merchant_id, v_test_order_id, v_project_id, 1,
            500, 500, NULL, NULL,
            'sandbox_buyer@treetokens.org', 'Carlos', 'Pérez',
            'en', 'sample_hash_sha256_sandbox_001', '{"order": "test", "env": "sandbox"}'::jsonb, true
        );
    EXCEPTION WHEN unique_violation THEN
        v_sandbox_dup_rejected := true;
    END;

    IF NOT v_sandbox_dup_rejected THEN
        RAISE EXCEPTION 'TEST 4 FALLIDO: El motor permitió insertar una orden duplicada en Sandbox violando uq_merchant_order.';
    END IF;

    RAISE NOTICE '✓ TEST 4 EXITOSO: Idempotencia sandbox-safe, Patrón Outbox (published_at NULL -> timestamp) y orden PENDING con fx_rate/kg_co2_offset NULL verificados.';
END $$;

-- ----------------------------------------------------------------------------
-- TEST 5: INMUTABILIDAD ABSOLUTA DEL LIBRO MAYOR (US-3 / SC-002 / LEY I)
-- ----------------------------------------------------------------------------
DO $$
DECLARE
    v_merchant_id UUID;
    v_ledger_id UUID;
    v_update_blocked BOOLEAN := false;
    v_delete_blocked BOOLEAN := false;
BEGIN
    SELECT id INTO v_merchant_id FROM merchants WHERE code = 'tienda-demo';

    -- Insertar asiento contable válido
    INSERT INTO merchant_ledger (
        merchant_id, entry_type, amount_cop, resulting_balance_cop, reference_id
    ) VALUES (
        v_merchant_id, 'DEBIT_OFFSET', 500, 500, 'REF-IMMUTABLE-TEST'
    ) RETURNING id INTO v_ledger_id;

    -- Intento 1: UPDATE (debe ser bloqueado por el disparador)
    BEGIN
        UPDATE merchant_ledger SET amount_cop = 9999 WHERE id = v_ledger_id;
    EXCEPTION WHEN integrity_constraint_violation THEN
        v_update_blocked := true;
    END;

    IF NOT v_update_blocked THEN
        RAISE EXCEPTION 'TEST 5 FALLIDO: El disparador de inmutabilidad NO bloqueó la sentencia UPDATE.';
    END IF;

    -- Intento 2: DELETE (debe ser bloqueado por el disparador)
    BEGIN
        DELETE FROM merchant_ledger WHERE id = v_ledger_id;
    EXCEPTION WHEN integrity_constraint_violation THEN
        v_delete_blocked := true;
    END;

    IF NOT v_delete_blocked THEN
        RAISE EXCEPTION 'TEST 5 FALLIDO: El disparador de inmutabilidad NO bloqueó la sentencia DELETE.';
    END IF;

    RAISE NOTICE '✓ TEST 5 EXITOSO: 100%% de mutaciones (UPDATE/DELETE) en merchant_ledger fueron bloqueadas.';
END $$;

-- ----------------------------------------------------------------------------
-- TEST 6: SALDO ATÓMICO BEFORE INSERT, SALDO RODANTE Y ANTI-DOBLE COBRO (US-3 / LEY I)
-- ----------------------------------------------------------------------------
DO $$
DECLARE
    v_merchant_id UUID;
    v_start_bal BIGINT;
    v_ledger_bal BIGINT;
    v_after_sept BIGINT;
    v_after_oct BIGINT;
    v_final_bal BIGINT;
    v_discrepancy BIGINT;
    v_double_charge_blocked BOOLEAN := false;
BEGIN
    SELECT id, current_balance_cop INTO v_merchant_id, v_start_bal FROM merchants WHERE code = 'tienda-demo';

    -- Paso 1: Acumular consumo facturable de Septiembre ($5.000 COP) SIN especificar resulting_balance_cop
    -- El trigger BEFORE INSERT (trg_apply_ledger_entry) debe calcularlo atómicamente con FOR UPDATE
    INSERT INTO merchant_ledger (
        merchant_id, entry_type, amount_cop, reference_id
    ) VALUES (
        v_merchant_id, 'DEBIT_OFFSET', 5000, 'INV-2026-09-CUTOFF'
    ) RETURNING resulting_balance_cop INTO v_ledger_bal;

    SELECT current_balance_cop INTO v_after_sept FROM merchants WHERE id = v_merchant_id;
    IF v_ledger_bal != v_start_bal + 5000 OR v_after_sept != v_start_bal + 5000 THEN
        RAISE EXCEPTION 'TEST 6 FALLIDO: Cálculo atómico tras consumo de septiembre incorrecto. Ledger: %, Merchant: %', v_ledger_bal, v_after_sept;
    END IF;

    -- Paso 2: Nuevas compensaciones emitidas el 1-2 de Octubre ($4.000 COP adicionales)
    -- Se pasa deliberadamente resulting_balance_cop = 0 (desactualizado) para verificar que el trigger lo sobrescribe
    INSERT INTO merchant_ledger (
        merchant_id, entry_type, amount_cop, resulting_balance_cop, reference_id
    ) VALUES (
        v_merchant_id, 'DEBIT_OFFSET', 4000, 0, 'ORD-OCT-001'
    ) RETURNING resulting_balance_cop INTO v_ledger_bal;

    SELECT current_balance_cop INTO v_after_oct FROM merchants WHERE id = v_merchant_id;
    IF v_ledger_bal != v_start_bal + 9000 OR v_after_oct != v_start_bal + 9000 THEN
        RAISE EXCEPTION 'TEST 6 FALLIDO: Trigger BEFORE INSERT no sobrescribió saldo desactualizado en octubre. Ledger: %, Merchant: %', v_ledger_bal, v_after_oct;
    END IF;

    -- Paso 3: Pago recibido por la factura de Septiembre ($5.000 COP de abono CREDIT_PAYMENT)
    -- El saldo rodante NO vuelve a cero; debe quedar exactamente en v_start_bal + 4000 COP
    INSERT INTO merchant_ledger (
        merchant_id, entry_type, amount_cop, reference_id
    ) VALUES (
        v_merchant_id, 'CREDIT_PAYMENT', 5000, 'PAY-INV-2026-09'
    ) RETURNING resulting_balance_cop INTO v_ledger_bal;

    SELECT current_balance_cop INTO v_final_bal FROM merchants WHERE id = v_merchant_id;
    IF v_ledger_bal != v_start_bal + 4000 OR v_final_bal != v_start_bal + 4000 THEN
        RAISE EXCEPTION 'TEST 6 FALLIDO: El saldo rodante no coincide con los 4000 COP de octubre. Ledger: %, Merchant: %', v_ledger_bal, v_final_bal;
    END IF;

    -- Paso 4: Validar ADJUSTMENT con direction = CREDIT (-200) y DEBIT (+200) en trigger y vista de auditoría
    INSERT INTO merchant_ledger (
        merchant_id, entry_type, amount_cop, reference_id, metadata
    ) VALUES (
        v_merchant_id, 'ADJUSTMENT', 200, 'ADJ-CREDIT-001', '{"direction": "CREDIT", "reason": "test_credit_adj"}'::jsonb
    ) RETURNING resulting_balance_cop INTO v_ledger_bal;

    IF v_ledger_bal != v_start_bal + 3800 THEN
        RAISE EXCEPTION 'TEST 6 FALLIDO: ADJUSTMENT con direction=CREDIT no restó correctamente. Obtenido: %', v_ledger_bal;
    END IF;

    INSERT INTO merchant_ledger (
        merchant_id, entry_type, amount_cop, reference_id, metadata
    ) VALUES (
        v_merchant_id, 'ADJUSTMENT', 200, 'ADJ-DEBIT-001', '{"direction": "DEBIT", "reason": "test_debit_adj"}'::jsonb
    ) RETURNING resulting_balance_cop INTO v_ledger_bal;

    IF v_ledger_bal != v_start_bal + 4000 THEN
        RAISE EXCEPTION 'TEST 6 FALLIDO: ADJUSTMENT con direction=DEBIT no sumó correctamente. Obtenido: %', v_ledger_bal;
    END IF;

    -- Paso 5: Protección anti-doble cobro (uq_ledger_debit_per_order)
    -- Intentar cobrar de nuevo DEBIT_OFFSET para (v_merchant_id, 'ORD-OCT-001') DEBE fallar con unique_violation
    BEGIN
        INSERT INTO merchant_ledger (
            merchant_id, entry_type, amount_cop, reference_id
        ) VALUES (
            v_merchant_id, 'DEBIT_OFFSET', 4000, 'ORD-OCT-001'
        );
    EXCEPTION WHEN unique_violation THEN
        v_double_charge_blocked := true;
    END;

    IF NOT v_double_charge_blocked THEN
        RAISE EXCEPTION 'TEST 6 FALLIDO: El índice único parcial uq_ledger_debit_per_order NO bloqueó un doble cobro DEBIT_OFFSET.';
    END IF;

    -- Verificar que tras el rollback del doble cobro el saldo en merchants permanece intacto
    SELECT current_balance_cop INTO v_final_bal FROM merchants WHERE id = v_merchant_id;
    IF v_final_bal != v_start_bal + 4000 THEN
        RAISE EXCEPTION 'TEST 6 FALLIDO: El rollback de doble cobro dejó saldo inconsistente en merchants: %', v_final_bal;
    END IF;

    -- Paso 6: Validar vista de auditoría (discrepancy_cop debe ser 0)
    SELECT discrepancy_cop INTO v_discrepancy FROM v_merchant_balance_audit WHERE merchant_id = v_merchant_id;
    IF v_discrepancy != 0 THEN
        RAISE EXCEPTION 'TEST 6 FALLIDO: Vista v_merchant_balance_audit reporta discrepancia de % COP', v_discrepancy;
    END IF;

    RAISE NOTICE '✓ TEST 6 EXITOSO: Trigger atómico BEFORE INSERT, saldo rodante, ADJUSTMENT bidireccional y blindaje anti-doble cobro verificados (discrepancia = 0).';
END $$;

-- ----------------------------------------------------------------------------
-- TEST 7: PROTECCIÓN CONTRA BORRADO FÍSICO (ON DELETE RESTRICT / FR-013)
-- ----------------------------------------------------------------------------
DO $$
DECLARE
    v_merchant_id UUID;
    v_delete_prevented BOOLEAN := false;
BEGIN
    SELECT id INTO v_merchant_id FROM merchants WHERE code = 'tienda-demo';

    BEGIN
        DELETE FROM merchants WHERE id = v_merchant_id;
    EXCEPTION WHEN foreign_key_violation OR restrict_violation THEN
        v_delete_prevented := true;
    END;

    IF NOT v_delete_prevented THEN
        RAISE EXCEPTION 'TEST 7 FALLIDO: ON DELETE RESTRICT no bloqueó el borrado de merchant con historial.';
    END IF;

    RAISE NOTICE '✓ TEST 7 EXITOSO: ON DELETE RESTRICT impidió exitosamente la eliminación física de registros maestros.';
END $$;

-- ----------------------------------------------------------------------------
-- TEST 8: RESILIENCIA EN DLQ Y RESOLUCIÓN ASISTIDA (US-4 / FR-010)
-- ----------------------------------------------------------------------------
DO $$
DECLARE
    v_merchant_id UUID;
    v_user_id UUID;
    v_dlq_id UUID;
    v_resolved_check BOOLEAN;
BEGIN
    SELECT id INTO v_merchant_id FROM merchants WHERE code = 'tienda-demo';
    SELECT id INTO v_user_id FROM users WHERE email = 'admin@savingtheamazon.org';

    -- Registrar evento fallido en DLQ
    INSERT INTO dlq_events (
        merchant_id, order_id, payload_raw, error_code, error_stack, retry_count
    ) VALUES (
        v_merchant_id, 'ORD-FAIL-001', '{"retry": 5, "reason": "timeout"}'::jsonb,
        'CLIMATETRADE_HTTP_504', 'Error: Gateway Timeout at async worker line 42', 5
    ) RETURNING id INTO v_dlq_id;

    -- Simular resolución asistida por operador
    UPDATE dlq_events
    SET is_resolved = true,
        resolved_at = clock_timestamp(),
        resolved_by = v_user_id
    WHERE id = v_dlq_id;

    SELECT is_resolved INTO v_resolved_check FROM dlq_events WHERE id = v_dlq_id;
    IF NOT v_resolved_check THEN
        RAISE EXCEPTION 'TEST 8 FALLIDO: No se pudo marcar como resuelto el evento DLQ.';
    END IF;

    RAISE NOTICE '✓ TEST 8 EXITOSO: Registro y conciliación asistida en dlq_events verificados.';
END $$;

-- ----------------------------------------------------------------------------
-- TEST 9: CONTROL DE ACCESO, ROLES RBAC Y BCRYPT (US-5 / FR-011)
-- ----------------------------------------------------------------------------
DO $$
DECLARE
    v_admin RECORD;
    v_valid_auth BOOLEAN;
    v_invalid_auth BOOLEAN;
BEGIN
    SELECT * INTO v_admin FROM users WHERE email = 'admin@savingtheamazon.org';

    -- Validación con contraseña correcta
    v_valid_auth := (v_admin.password_hash = crypt('AdminSTA2026!*', v_admin.password_hash));
    IF NOT v_valid_auth THEN
        RAISE EXCEPTION 'TEST 9 FALLIDO: Autenticación bcrypt falló con contraseña válida.';
    END IF;

    -- Validación con contraseña incorrecta
    v_invalid_auth := (v_admin.password_hash = crypt('WrongPassword123!', v_admin.password_hash));
    IF v_invalid_auth THEN
        RAISE EXCEPTION 'TEST 9 FALLIDO: Autenticación bcrypt aceptó una contraseña incorrecta.';
    END IF;

    RAISE NOTICE '✓ TEST 9 EXITOSO: Hashing criptográfico bcrypt y verificación de roles RBAC completados.';
END $$;

-- ----------------------------------------------------------------------------
-- TEST 10: BENCHMARK DE RENDIMIENTO EN LECTURA DE BALANCE (SC-004)
-- ----------------------------------------------------------------------------
EXPLAIN ANALYZE
SELECT 
    m.code,
    m.current_balance_cop,
    l.id,
    l.entry_type,
    l.amount_cop,
    l.created_at
FROM merchants m
LEFT JOIN merchant_ledger l ON m.id = l.merchant_id
WHERE m.code = 'tienda-demo'
ORDER BY l.created_at DESC
LIMIT 50;

-- ----------------------------------------------------------------------------
-- TEST 11: COLUMNAS E ÍNDICE DEL WORKER ASÍNCRONO (spec 003 / LEY II / LEY IV)
-- ----------------------------------------------------------------------------
DO $$
DECLARE
    v_column_count INT;
    v_compensation RECORD;
    v_negative_rejected BOOLEAN := false;
BEGIN
    SELECT COUNT(*) INTO v_column_count
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'compensations'
      AND column_name IN ('purchase_requested_at', 'step_attempts', 'next_attempt_at', 'locked_until');
    IF v_column_count != 4 THEN
        RAISE EXCEPTION 'TEST 11 FALLIDO: Se esperaban 4 columnas del Worker en compensations, se encontraron %', v_column_count;
    END IF;

    INSERT INTO compensations (
        merchant_id, external_order_id, project_id, amount_customer_cop, cost_merchant_cop,
        customer_email, customer_first_name, customer_last_name, payload_hash, request_payload
    )
    SELECT m.id, 'ORD-VERIFY-WORKER', p.id, 500, 500,
           'test_buyer@treetokens.org', 'María', 'Gómez', 'sample_hash_sha256_worker', '{}'::jsonb
    FROM merchants m, projects p
    WHERE m.code = 'tienda-demo' AND p.climatetrade_project_id = 774 AND p.vintage_year = 2019
    RETURNING * INTO v_compensation;

    IF v_compensation.step_attempts != 0
        OR v_compensation.purchase_requested_at IS NOT NULL
        OR v_compensation.next_attempt_at IS NOT NULL
        OR v_compensation.locked_until IS NOT NULL THEN
        RAISE EXCEPTION 'TEST 11 FALLIDO: Una orden nueva debe nacer con 0 intentos, sin marca de compra, sin espera y sin reserva.';
    END IF;

    BEGIN
        UPDATE compensations SET step_attempts = -1 WHERE id = v_compensation.id;
    EXCEPTION WHEN check_violation THEN
        v_negative_rejected := true;
    END;
    IF NOT v_negative_rejected THEN
        RAISE EXCEPTION 'TEST 11 FALLIDO: step_attempts admitió un valor negativo.';
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_indexes WHERE schemaname = 'public' AND indexname = 'idx_compensations_worker_due'
    ) THEN
        RAISE EXCEPTION 'TEST 11 FALLIDO: No existe el índice idx_compensations_worker_due.';
    END IF;

    RAISE NOTICE '✓ TEST 11 EXITOSO: Columnas e índice del Worker asíncrono verificados.';
END $$;

-- ----------------------------------------------------------------------------
-- TEST 12: SESIONES, REGISTRO DE CAMBIOS Y PAGOS SIN DUPLICAR (spec 004 / LEY I)
-- ----------------------------------------------------------------------------
DO $$
DECLARE
    v_merchant_id UUID;
    v_user_id UUID;
    v_audit_id UUID;
    v_update_prevented BOOLEAN := false;
    v_delete_prevented BOOLEAN := false;
    v_duplicate_rejected BOOLEAN := false;
BEGIN
    SELECT id INTO v_merchant_id FROM merchants WHERE code = 'tienda-demo';

    INSERT INTO users (email, password_hash, role)
    VALUES ('verify-panel@treetokens.org', '!', 'STA_OPERATOR')
    RETURNING id INTO v_user_id;
    INSERT INTO user_sessions (token_hash, user_id, expires_at)
    VALUES (repeat('a', 64), v_user_id, clock_timestamp() + INTERVAL '8 hours');
    INSERT INTO user_access_tokens (token_hash, user_id, expires_at)
    VALUES (repeat('b', 64), v_user_id, clock_timestamp() + INTERVAL '24 hours');

    -- Al borrar la cuenta desaparecen sus sesiones y enlaces
    DELETE FROM users WHERE id = v_user_id;
    IF EXISTS (SELECT 1 FROM user_sessions WHERE user_id = v_user_id)
        OR EXISTS (SELECT 1 FROM user_access_tokens WHERE user_id = v_user_id) THEN
        RAISE EXCEPTION 'TEST 12 FALLIDO: Quedaron sesiones o enlaces de una cuenta borrada.';
    END IF;

    INSERT INTO admin_audit_log (user_id, action, entity_type, entity_id)
    SELECT id, 'merchant.updated', 'merchant', v_merchant_id
    FROM users WHERE email = 'admin@savingtheamazon.org'
    RETURNING id INTO v_audit_id;
    BEGIN
        UPDATE admin_audit_log SET action = 'otra' WHERE id = v_audit_id;
    EXCEPTION WHEN integrity_constraint_violation THEN
        v_update_prevented := true;
    END;
    BEGIN
        DELETE FROM admin_audit_log WHERE id = v_audit_id;
    EXCEPTION WHEN integrity_constraint_violation THEN
        v_delete_prevented := true;
    END;
    IF NOT v_update_prevented OR NOT v_delete_prevented THEN
        RAISE EXCEPTION 'TEST 12 FALLIDO: admin_audit_log admitió un cambio o un borrado.';
    END IF;

    INSERT INTO merchant_ledger (merchant_id, entry_type, amount_cop, reference_id)
    VALUES (v_merchant_id, 'CREDIT_PAYMENT', 100, 'BANCO-VERIFY-12');
    BEGIN
        INSERT INTO merchant_ledger (merchant_id, entry_type, amount_cop, reference_id)
        VALUES (v_merchant_id, 'CREDIT_PAYMENT', 100, ' banco-verify-12 ');
    EXCEPTION WHEN unique_violation THEN
        v_duplicate_rejected := true;
    END;
    IF NOT v_duplicate_rejected THEN
        RAISE EXCEPTION 'TEST 12 FALLIDO: Se registró dos veces un pago con la misma referencia.';
    END IF;

    RAISE NOTICE '✓ TEST 12 EXITOSO: Sesiones, registro de cambios inmutable y pagos sin duplicar verificados.';
END $$;

-- Las órdenes y asientos de esta suite no se conservan: el Worker compraría las órdenes PENDING.
ROLLBACK;

DO $$
BEGIN
    RAISE NOTICE '============================================================';
    RAISE NOTICE 'TODAS LAS PRUEBAS COMPLETADAS CON ÉXITO - Persistencia Lista';
    RAISE NOTICE '============================================================';
END $$;
