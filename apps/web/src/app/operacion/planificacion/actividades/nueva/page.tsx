import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { ActivityForm } from '@/components/operacion/schedule';
import { Card, PageHeader } from '@/components/ui';
import { requirePageUser } from '@/server/auth';
import { getCurrentProject } from '@/server/current-project';
import { eventParam, loadActivityFormData } from '@/server/schedule-form';

export const metadata: Metadata = { title: 'Nueva actividad' };

export default async function NuevaActividadPage({ searchParams }: { searchParams: Promise<{ evento?: string | string[] }> }) {
  await requirePageUser('schedule.write');
  const project = await getCurrentProject();
  if (!project) redirect('/operacion/planificacion');
  const data = await loadActivityFormData(project.id);
  if (!data) redirect('/operacion/planificacion');
  const event = eventParam((await searchParams).evento, data.events);

  return (
    <>
      <PageHeader title="Nueva actividad" subtitle={project.name} />
      <Card title="Datos de la actividad">
        <ActivityForm
          projectId={project.id}
          events={data.events}
          workers={data.workers}
          activities={data.activities}
          items={data.items}
          initial={{ eventId: event ?? '', startDate: project.startDate ?? '', endDate: project.startDate ?? '' }}
          returnEvent={event}
        />
      </Card>
    </>
  );
}
