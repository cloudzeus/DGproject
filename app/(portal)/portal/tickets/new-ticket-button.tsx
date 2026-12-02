'use client';

import { useState } from 'react';
import { createPortal } from 'react-dom';
import { Modal } from '@/components/ui/modal';
import { PortalNewTicketForm } from './new/portal-new-ticket-form';

/**
 * Το «Νέο αίτημα» ανοίγει modal αντί να πλοηγεί σε δική του σελίδα.
 * Όταν ανοίγει από έργο, το projectId αποδίδει το πραγματικό context προέλευσης.
 */
export function NewTicketButton({
  className,
  children = 'Νέο αίτημα',
  projectId,
}: {
  className?: string;
  children?: React.ReactNode;
  projectId?: string;
}) {
  const [open, setOpen] = useState(false);

  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className={className}>
        {children}
      </button>

      {open && createPortal(
        <Modal
          title="Νέο αίτημα"
          description={projectId
            ? 'Το αίτημα θα συνδεθεί με αυτό το έργο. Περιγράψτε το θέμα και θα μπορείτε να παρακολουθείτε την πορεία του εδώ.'
            : 'Περιγράψτε το θέμα. Θα λάβετε email επιβεβαίωσης και θα μπορείτε να παρακολουθείτε την πορεία του εδώ.'}
          onClose={() => setOpen(false)}
        >
          <PortalNewTicketForm projectId={projectId} onCancel={() => setOpen(false)} />
        </Modal>,
        document.body,
      )}
    </>
  );
}
