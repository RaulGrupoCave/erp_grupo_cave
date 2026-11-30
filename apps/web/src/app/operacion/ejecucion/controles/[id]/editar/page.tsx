import type { Metadata } from 'next';
import { notFound, redirect } from 'next/navigation';
import { getPreEventCheck, getWorker, listProjectEvents, listWorkers } from '@erp/db';
import { CheckEditForm } from '@/components/operacion/schedule';
import { Card, PageHeader } from '@/components/ui';
import { requirePageUser } from '@/server/auth';
import { getCurrentProject } from '@/server/current-project';
import { db } from '@/server/db';
import { eventParam } from '@/server/schedule-form';

export const metadata: Metadata = { title: 'Editar control previo' };

/** «AAAA-MM-DDTHH:mm» en hora de Guayaquil (UTC−5) para un campo datetime-local. */
function toLocalInput(date: Date | null): string {
  if (!date) return '';
  return new Date(date.getTime() - 5 * 3_600_000).toISOString().slice(0, 16);
}

export default async function EditarControlPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ evento?: string | string[] }>;
}) {
  await requirePageUser('checks.manage');
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const project = await getCurrentProject();
  if (!project) redirect('/operacion/ejecucion');
  const check = await getPreEventCheck(db(), id);
  if (!check || check.projectId !== project.id) notFound();
  const [events, workers, current] = await Promise.all([
    listProjectEvents(db(), project.id),
    listWorkers(db(), { onlyActive: true }),
    check.workerId ? getWorker(db(), check.workerId) : Promise.resolve(null),
  ]);
  const eventOptions = events.map((event) => ({ id: event.id, name: event.name }));

  return (
    <>
      <PageHeader title="Editar control previo" subtitle={project.name} />
      <Card title="Datos del control">
        <CheckEditForm
          projectId={project.id}
          events={eventOptions}
          workers={workers.map((worker) => ({ id: worker.id, name: worker.fullName }))}
          initial={{
            id: check.id,
            version: String(check.version),
            description: check.description,
            eventId: check.eventId ?? '',
            workerId: check.workerId ?? '',
            currentWorkerId: check.workerId ?? '',
            currentWorkerName: current?.fullName ?? '',
            dueAt: toLocalInput(check.dueAt),
          }}
          returnEvent={eventParam((await searchParams).evento, eventOptions)}
        />
      </Card>
    </>
  );
}
