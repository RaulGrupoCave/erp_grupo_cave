import type { Metadata } from 'next';
import { notFound, redirect } from 'next/navigation';
import { getActivity, getWorker } from '@erp/db';
import { ActivityForm } from '@/components/operacion/schedule';
import { Card, PageHeader } from '@/components/ui';
import { requirePageUser } from '@/server/auth';
import { getCurrentProject } from '@/server/current-project';
import { db } from '@/server/db';
import { eventParam, loadActivityFormData } from '@/server/schedule-form';

export const metadata: Metadata = { title: 'Editar actividad' };

export default async function EditarActividadPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ evento?: string | string[] }>;
}) {
  await requirePageUser('schedule.write');
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const project = await getCurrentProject();
  if (!project) redirect('/operacion/planificacion');
  const activity = await getActivity(db(), id);
  // Solo actividades del proyecto que se está viendo.
  if (!activity || activity.projectId !== project.id) notFound();
  const data = await loadActivityFormData(project.id, activity.id);
  if (!data) redirect('/operacion/planificacion');
  const workerName = activity.workerId ? ((await getWorker(db(), activity.workerId))?.fullName ?? '') : '';

  return (
    <>
      <PageHeader title="Editar actividad" subtitle={`${activity.name} · ${project.name}`} />
      <Card title="Datos de la actividad">
        <ActivityForm
          projectId={project.id}
          events={data.events}
          workers={data.workers}
          activities={data.activities}
          items={data.items}
          initial={{
            id: activity.id,
            version: String(activity.version),
            name: activity.name,
            eventId: activity.eventId ?? '',
            startDate: activity.startDate,
            endDate: activity.endDate,
            isMilestone: activity.isMilestone ? 'on' : '',
            responsible: activity.wholeTeam ? 'equipo' : (activity.workerId ?? ''),
            workerId: activity.workerId ?? '',
            workerName,
            dependsOnId: activity.dependsOnId ?? '',
            notes: activity.notes ?? '',
            itemIds: activity.itemIds.join(','),
          }}
          returnEvent={eventParam((await searchParams).evento, data.events)}
        />
      </Card>
    </>
  );
}
