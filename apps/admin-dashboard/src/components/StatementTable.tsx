import { formatBalance, formatCop } from '@/lib/format';
import type { AccountStatement } from '@/server/application/ports/ledger.repository';

type Totals = Pick<
  AccountStatement,
  'openingCop' | 'chargesCop' | 'paymentsCop' | 'adjustmentsCop' | 'closingCop'
>;

const AMOUNT_CELL = 'whitespace-nowrap px-3 py-2.5 text-right tabular-nums';

function sumStatements(statements: readonly AccountStatement[]): Totals {
  const sum = (key: keyof Totals) =>
    statements.reduce((total, statement) => total + statement[key], 0);
  return {
    openingCop: sum('openingCop'),
    chargesCop: sum('chargesCop'),
    paymentsCop: sum('paymentsCop'),
    adjustmentsCop: sum('adjustmentsCop'),
    closingCop: sum('closingCop'),
  };
}

function AmountCells({ totals }: { readonly totals: Totals }) {
  return (
    <>
      <td className={AMOUNT_CELL}>{formatBalance(totals.openingCop)}</td>
      <td className={AMOUNT_CELL}>{formatCop(totals.chargesCop)}</td>
      <td className={AMOUNT_CELL}>{formatCop(totals.paymentsCop)}</td>
      <td className={AMOUNT_CELL}>{formatCop(totals.adjustmentsCop)}</td>
      <td className={`${AMOUNT_CELL} font-semibold`}>{formatBalance(totals.closingCop)}</td>
    </>
  );
}

interface StatementTableProps {
  readonly statements: readonly AccountStatement[];
}

/** Opening balance + charges - payments + adjustments = closing balance. */
export function StatementTable({ statements }: StatementTableProps) {
  if (statements.length === 0) {
    return (
      <p className="px-5 py-10 text-center text-sm text-ink-secondary">
        No encontramos ningún comercio.
      </p>
    );
  }
  return (
    <div className="overflow-x-auto">
      <table className="studio-table w-full border-collapse text-left">
        <thead>
          <tr className="bg-surface-muted text-[11px] font-semibold text-ink-secondary">
            <th className="px-3.5 py-2.5" scope="col">Comercio</th>
            <th className="px-3 py-2.5 text-right" scope="col">Saldo anterior</th>
            <th className="px-3 py-2.5 text-right" scope="col">Cobros</th>
            <th className="px-3 py-2.5 text-right" scope="col">Pagos</th>
            <th className="px-3 py-2.5 text-right" scope="col">Ajustes</th>
            <th className="px-3 py-2.5 text-right" scope="col">Saldo final</th>
          </tr>
        </thead>
        <tbody className="text-xs">
          {statements.map((statement) => (
            <tr key={statement.merchantId}>
              <th className="px-3.5 py-2.5 text-left font-medium" scope="row">
                {statement.name}
                {statement.movementCount === 0 && (
                  <p className="text-[11px] font-normal text-ink-secondary">
                    Sin movimientos este mes
                  </p>
                )}
              </th>
              <AmountCells totals={statement} />
            </tr>
          ))}
        </tbody>
        {statements.length > 1 && (
          <tfoot className="border-t border-slate-200 bg-surface-muted text-xs font-semibold">
            <tr>
              <th className="px-3.5 py-2.5 text-left" scope="row">
                Total
                {statements.some(({ closingCop }) => closingCop < 0) && (
                  <p className="text-[11px] font-normal text-ink-secondary">
                    Descuenta los saldos a favor
                  </p>
                )}
              </th>
              <AmountCells totals={sumStatements(statements)} />
            </tr>
          </tfoot>
        )}
      </table>
    </div>
  );
}
