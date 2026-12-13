'use client'

import { useState, useTransition } from 'react'
import { acceptStaffInvite } from './actions'

export default function JoinInvite({ inviteId, businessName }: { inviteId: string; businessName: string }) {
  const [pending, startTransition] = useTransition()
  const [error, setError] = useState<string | null>(null)

  function join() {
    setError(null)
    startTransition(async () => {
      const res = await acceptStaffInvite(inviteId)
      if (res?.error) setError(res.error)
    })
  }

  return (
    <div className="rounded-xl border border-hair bg-surface p-4 space-y-3">
      <div className="space-y-0.5">
        <p className="text-[11px] font-medium text-ink-4 uppercase tracking-wider">You were invited</p>
        <p className="text-sm font-semibold text-ink">Join {businessName}</p>
        <p className="text-xs text-ink-3">You&apos;ll use the register and daily tools. The owner manages settings, pay and reports.</p>
      </div>
      {error && <p className="text-xs text-danger">{error}</p>}
      <button
        type="button"
        onClick={join}
        disabled={pending}
        className="w-full py-2.5 btn-primary rounded-lg text-sm font-semibold disabled:opacity-50 disabled:cursor-not-allowed"
      >
        {pending ? 'Joining…' : `Join ${businessName}`}
      </button>
    </div>
  )
}
