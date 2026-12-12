import { useRef, useState } from 'react'
import { Button } from './components/ui/button'
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from './components/ui/dialog'
import type { JobLabSource } from './supabase'

export function DeleteSubmissionButton({ source, submissionId, returnTo }: {
  source: JobLabSource
  submissionId: string
  returnTo: string
}) {
  const [open, setOpen] = useState(false)
  const [status, setStatus] = useState<'idle' | 'deleting' | 'error'>('idle')
  const deleting = useRef(false)

  async function remove() {
    if (deleting.current) return
    deleting.current = true
    setStatus('deleting')
    try {
      await source.deleteSubmission(submissionId)
      window.location.hash = returnTo
    } catch {
      deleting.current = false
      setStatus('error')
    }
  }

  return <Dialog open={open} onOpenChange={(next) => {
    if (deleting.current) return
    setOpen(next)
    setStatus('idle')
  }}>
    <DialogTrigger asChild>
      <Button type="button" variant="outline">Удалить решение</Button>
    </DialogTrigger>
    <DialogContent showCloseButton={false}>
      <DialogTitle>Удалить отправленное решение?</DialogTitle>
      <DialogDescription>
        Решение, его разбор и связанные с ним приглашения исчезнут. Черновик и другие попытки сохранятся.
      </DialogDescription>
      {status === 'error' && <p role="alert">Не удалось удалить решение. Попробуйте ещё раз.</p>}
      <div className="answer-actions">
        <DialogClose asChild><Button type="button" variant="outline" disabled={status === 'deleting'}>Отмена</Button></DialogClose>
        <Button type="button" variant="destructive" disabled={status === 'deleting'} onClick={() => { void remove() }}>
          {status === 'deleting' ? 'Удаляем…' : 'Удалить решение'}
        </Button>
      </div>
    </DialogContent>
  </Dialog>
}
