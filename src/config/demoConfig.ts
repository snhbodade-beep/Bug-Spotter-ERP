import { UserRole } from "../types";

/**
 * Single switch to toggle the demo login switcher and automatic demo account seeding.
 * Set DEMO_MODE = false before deploying to production, and remove the commented
 * demo-seeding branch in firestore.rules.
 */
export const DEMO_MODE = true;

export const DEMO_PASSWORD = "password123";

export interface DemoAccountDescriptor {
  email: string;
  name: string;
  role: UserRole;
  description: string;
}

export const DEMO_ACCOUNTS: DemoAccountDescriptor[] = [
  {
    email: "superadmin@bugspotter.in",
    name: "Master Super Admin",
    role: "SUPER_ADMIN",
    description: "Full access including User Management, Role Assignment, and Settings"
  },
  {
    email: "admin@bugspotter.in",
    name: "Admin Officer",
    role: "ADMIN",
    description: "Manage students, courses, batches, fees & expenses; view users (no role/settings edits)"
  },
  {
    email: "contributor@bugspotter.in",
    name: "Staff Contributor",
    role: "CONTRIBUTOR",
    description: "Create records and edit only records they created"
  },
  {
    email: "management@bugspotter.in",
    name: "Executive Management",
    role: "READ_ONLY_MANAGEMENT",
    description: "View dashboards and financial reports only (no create/edit/delete)"
  }
];
