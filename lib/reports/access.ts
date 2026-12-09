/**
 * Ποιος επιτρέπεται να παράγει αναφορές έργου.
 *
 * Μοιράζεται από την αναφορά email (server action) και από το route της
 * 15ήμερης αναφοράς, ώστε ο έλεγχος να υπάρχει μία φορά.
 */
import { auth } from '@/auth'
import { prisma } from '@/lib/prisma'

export async function requireProjectReporter(projectId: string) {
  const session = await auth()
  if (!session?.user?.id) throw new Error('Unauthorized')
  const role = session.user.role
  if (role === 'viewer') throw new Error('Forbidden')
  if (role === 'admin' || role === 'manager') return session.user
  const project = await prisma.project.findUnique({
    where: { id: projectId },
    select: { ownerId: true },
  })
  if (!project) throw new Error('Project not found')
  if (project.ownerId !== session.user.id) {
    const member = await prisma.projectMember.findUnique({
      where: { projectId_userId: { projectId, userId: session.user.id } },
    })
    if (!member) throw new Error('Forbidden')
  }
  return session.user
}
