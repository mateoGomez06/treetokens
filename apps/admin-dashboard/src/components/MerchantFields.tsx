import { TextField } from './FormControls';

interface MerchantFieldsProps {
  readonly defaults?: {
    readonly name: string;
    readonly contactEmail: string;
    readonly rateCop: number;
  };
}

/** What can be written when creating a merchant and changed later. */
export function MerchantFields({ defaults }: MerchantFieldsProps) {
  return (
    <>
      <TextField
        autoComplete="off"
        defaultValue={defaults?.name}
        id="nombre"
        label="Nombre del comercio"
        maxLength={255}
        required
      />
      <TextField
        autoComplete="off"
        defaultValue={defaults?.contactEmail}
        id="correo"
        label="Correo de contacto"
        maxLength={255}
        required
        type="email"
      />
      <TextField
        autoComplete="off"
        defaultValue={defaults?.rateCop}
        hint={
          defaults === undefined
            ? 'Pesos enteros que STA le cobra por cada bono.'
            : 'Solo cambia las órdenes nuevas. Las anteriores conservan su valor.'
        }
        id="tarifa"
        inputMode="numeric"
        label="Tarifa por bono"
        maxLength={12}
        required
      />
    </>
  );
}
