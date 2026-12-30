import { ExternalLink } from 'lucide-react';

import type { Certificate } from '@/server/domain/certificate';

export function CertificateLink({ certificate }: { readonly certificate: Certificate }) {
  switch (certificate.kind) {
    case 'AVAILABLE':
      return (
        <a
          className="relative z-10 inline-flex items-center gap-1 font-semibold text-forest hover:underline"
          href={certificate.url}
          rel="noopener noreferrer"
          target="_blank"
        >
          Ver certificado
          <ExternalLink aria-hidden="true" className="h-3 w-3" />
        </a>
      );
    case 'SIMULATED':
      return <span className="text-ink-secondary">Simulado</span>;
    case 'NOT_READY':
      return <span className="text-ink-secondary">Aún no está listo</span>;
  }
}
