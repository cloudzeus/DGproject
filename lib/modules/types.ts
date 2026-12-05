/**
 * Κοινοί τύποι για τις Λειτουργικές Ενότητες.
 *
 * Τα enums γεννιούνται από το Prisma. Τα ξανα-εξάγουμε από εδώ ώστε ο υπόλοιπος
 * κώδικας των ενοτήτων να έχει ΕΝΑ σημείο εισαγωγής, και να μη σκορπιστούν
 * imports του `@prisma/client` σε pure modules που δεν αγγίζουν βάση.
 */
export type {
  AcceptanceEvidenceKind,
  AcceptanceRequestStatus,
  AcceptanceScope,
  ModuleAcceptanceStatus,
  ModuleMeetingKind,
  ModuleSystemKind,
} from '@prisma/client'
