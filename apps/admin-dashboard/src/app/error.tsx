'use client';

import { Message } from '@/components/Message';

export default function ErrorPage({ retry }: { readonly retry: () => void }) {
  return (
    <Message
      text="Los datos están a salvo: solo falló la conexión. Intenta de nuevo en un momento."
      title="No pudimos cargar los datos"
    >
      <button
        className="h-10 rounded-full bg-obsidian px-5 text-sm font-medium text-white transition-opacity hover:opacity-90"
        onClick={() => retry()}
        type="button"
      >
        Reintentar
      </button>
    </Message>
  );
}
