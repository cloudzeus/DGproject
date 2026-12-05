import { prisma } from '@/lib/prisma'
import type { ModuleSystemKind } from './types'

/**
 * Οι δύο μόνιμες ενότητες κάθε έργου. Δεν σβήνονται και δεν μετονομάζονται.
 *
 * Οι κωδικοί ΠΡΕΠΕΙ να ταξινομούνται πριν το "REQ-": το `lib/proposals/convert.ts`
 * βρίσκει τον επόμενο REQ-NNN με `orderBy: { code: 'desc' }` και regex
 * `^REQ-(\d+)$`. Κωδικός που ταξινομείται μετά, γίνεται το πρώτο αποτέλεσμα, ο
 * parser επιστρέφει 0, και η σειρά ξεκινά από REQ-001 πάνω σε υπάρχοντα κωδικό.
 */
export const SYSTEM_MODULES = [
  {
    kind: 'out_of_contract' as ModuleSystemKind,
    code: 'AAA-EXTRA',
    title: 'Εκτός σύμβασης',
    description:
      'Ουρά εργασίας, όχι προορισμός. Ό,τι μπαίνει εδώ πρέπει είτε να συμβασιοποιηθεί και να γίνει δική του ενότητα, είτε να κριθεί εκτός scope. Το έργο δεν ολοκληρώνεται όσο έχει περιεχόμενο.',
  },
  {
    kind: 'out_of_scope' as ModuleSystemKind,
    code: 'AAA-OUTSCOPE',
    title: 'Εκτός scope έργου',
    description:
      'Τεκμηριωμένες εξαιρέσεις: ό,τι ζητήθηκε και συμφωνήθηκε ότι δεν γίνεται σε αυτό το έργο. Δεν μπλοκάρει την ολοκλήρωση.',
  },
] as const

/** Οι μόνιμες ενότητες πάνε πάντα τελευταίες στο UI. */
const SYSTEM_MODULE_ORDER_BASE = 9000

/**
 * Έργο χωρίς πελάτη δεν έχει ποιον να ζητήσει αποδοχή, άρα δεν έχει ενότητες.
 * Το `isInternal` είναι ρητό· το `primaryCompanyId = null` σημαίνει «ο πελάτης
 * δεν έχει οριστεί ακόμα» — και στις δύο περιπτώσεις δεν υπάρχει αποδέκτης.
 */
export function projectUsesModules(project: {
  isInternal: boolean
  primaryCompanyId: string | null
}): boolean {
  return !project.isInternal && project.primaryCompanyId !== null
}

/**
 * Εξασφαλίζει τις δύο μόνιμες ενότητες. Idempotent, και καλείται κατά τη φόρτωση
 * της καρτέλας — έτσι καλύπτονται και τα έργα που υπήρχαν πριν τη λειτουργία,
 * χωρίς data migration.
 *
 * Σε update δεν αγγίζει τίτλο/περιγραφή: ο χρήστης δεν τα αλλάζει, αλλά ούτε
 * εμείς τα επαναφέρουμε σε κάθε φόρτωση.
 */
export async function ensureSystemModules(projectId: string): Promise<void> {
  const project = await prisma.project.findUnique({
    where: { id: projectId },
    select: { id: true, ownerId: true, isInternal: true, primaryCompanyId: true },
  })
  if (!project || !projectUsesModules(project)) return

  for (const [index, module] of SYSTEM_MODULES.entries()) {
    await prisma.projectRequirement.upsert({
      where: { projectId_code: { projectId, code: module.code } },
      update: {},
      create: {
        projectId,
        code: module.code,
        title: module.title,
        description: module.description,
        systemKind: module.kind,
        order: SYSTEM_MODULE_ORDER_BASE + index,
        createdById: project.ownerId,
      },
    })
  }
}
