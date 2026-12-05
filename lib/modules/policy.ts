import type { UserRole } from '@prisma/client'
import { canApprove } from '@/lib/approval'
import { projectUsesModules } from './system-modules'

/**
 * Ποιος μπορεί να ζητήσει αποδοχή, και ποιος μπορεί να την δώσει.
 *
 * Καθαρές συναρτήσεις: το «ποιος υπέγραψε» είναι το σημείο που θα αμφισβητηθεί,
 * και ο έλεγχος πρέπει να διαβάζεται χωρίς να τρέξει το app.
 */

/**
 * «Έχει ξεκινήσει το έργο». Πριν ξεκινήσει δεν υπάρχει τίποτα να παραληφθεί,
 * οπότε αίτημα αποδοχής δεν φεύγει.
 */
export function projectHasStarted(
  project: { status: string; startDate: Date | null },
  now: Date = new Date(),
): boolean {
  if (project.status === 'active') return true
  return project.startDate !== null && project.startDate.getTime() <= now.getTime()
}

/**
 * Από την πλευρά της ομάδας. Το `reason` είναι ελληνικό και πάει στην οθόνη:
 * ένα κουμπί που δεν δουλεύει χωρίς εξήγηση είναι bug report.
 */
export function canRequestAcceptance(
  actor: { id: string; role: UserRole },
  project: {
    ownerId: string
    approverId: string | null
    status: string
    startDate: Date | null
    isInternal: boolean
    primaryCompanyId: string | null
  },
  now: Date = new Date(),
): { allowed: boolean; reason?: string } {
  if (!projectUsesModules(project)) {
    return { allowed: false, reason: 'Το έργο δεν έχει πελάτη, οπότε δεν υπάρχει ποιος να αποδεχτεί.' }
  }
  if (!projectHasStarted(project, now)) {
    return { allowed: false, reason: 'Το έργο δεν έχει ξεκινήσει ακόμα.' }
  }
  if (!canApprove({ approverId: project.approverId, ownerId: project.ownerId, userId: actor.id, userRole: actor.role })) {
    return { allowed: false, reason: 'Αίτημα αποδοχής στέλνει ο υπεύθυνος του έργου, ο εγκρίνων, ή διαχειριστής.' }
  }
  return { allowed: true }
}

/**
 * Από την πλευρά του πελάτη, στο portal. Fail-closed.
 *
 * Διαβάζει ΜΟΝΟ το `request.requestedToId`, ποτέ την τρέχουσα επαφή του έργου:
 * αλλαγή επαφής μετά την αποστολή δεν ακυρώνει σταλμένο αίτημα και δεν αλλοιώνει
 * παλιό τεκμήριο.
 */
export function canAcceptInPortal(
  actor: { id: string; userType?: string; companyId?: string | null },
  request: { requestedToId: string; projectId: string; status: string },
  scope: { companyId: string; projectIds: string[] },
): boolean {
  if (actor.userType !== 'customer' || !actor.companyId) return false
  if (actor.companyId !== scope.companyId) return false
  if (!scope.projectIds.includes(request.projectId)) return false
  if (request.status !== 'pending') return false
  return actor.id === request.requestedToId
}
