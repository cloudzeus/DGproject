'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { Send20Regular } from '@fluentui/react-icons';
import { Button } from '@/components/ui/button';
import { RichTextEditor } from '@/components/ui/rich-text-editor';
import { replyToPortalTicket } from '../../actions';

export function PortalTicketReply({
  ticketId,
  needsInfo,
}: {
  ticketId: string;
  needsInfo: boolean;
}) {
  const router = useRouter();
  const [body, setBody] = useState('');
  const [plain, setPlain] = useState('');
  // Ο editor είναι μη ελεγχόμενος: για να καθαρίσει μετά την αποστολή τον ξαναστήνουμε.
  const [editorKey, setEditorKey] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  const [pending, startTransition] = useTransition();

  return (
    <div className="mt-4 rounded-xl border border-fluent-neutral-20 bg-white p-4">
      {needsInfo && (
        <p className="mb-3 rounded-lg bg-[#fff4ce] p-3 text-sm text-fluent-neutral-80">
          Η ομάδα περιμένει την απάντησή σας για να συνεχίσει.
        </p>
      )}
      {sent && <p className="mb-2 text-sm text-green-700">Η απάντησή σας καταγράφηκε.</p>}
      {error && <p className="mb-2 text-sm text-red-600">{error}</p>}

      <RichTextEditor
        key={editorKey}
        ariaLabel="Η απάντησή σας"
        disabled={pending}
        minHeight={110}
        placeholder="Η απάντησή σας…"
        onChange={(html, nextPlain) => {
          setBody(html);
          setPlain(nextPlain);
          setSent(false);
        }}
      />
      <Button
        className="mt-2"
        variant="primary"
        icon={<Send20Regular />}
        disabled={pending || plain.length === 0}
        onClick={() =>
          startTransition(async () => {
            setError(null);
            const res = await replyToPortalTicket(ticketId, body);
            if (!res.ok) {
              setError(res.error);
              return;
            }
            setBody('');
            setPlain('');
            setEditorKey((k) => k + 1);
            setSent(true);
            router.refresh();
          })
        }
      >
        Αποστολή
      </Button>
    </div>
  );
}
