import Link from 'next/link';

import { Message } from '@/components/Message';

export default function NotFoundPage() {
  return (
    <Message text="Puede que el enlace esté incompleto." title="No encontramos esta página">
      <Link
        className="inline-flex h-10 items-center rounded-full bg-obsidian px-5 text-sm font-medium text-white transition-opacity hover:opacity-90"
        href="/"
      >
        Ir al resumen
      </Link>
    </Message>
  );
}
