import { config } from 'dotenv';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import bcrypt from 'bcrypt';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient, Role } from '../src/generated/prisma/client.js';

// Load the monorepo root .env (three levels up from apps/api/prisma).
const here = dirname(fileURLToPath(import.meta.url));
config({ path: resolve(here, '../../../.env') });

const BCRYPT_COST = 12;

// DEV-ONLY credentials for local development seeding. Never run in production.
const DEV_ADMIN_PASSWORD = 'Admin123!';
const DEV_PROFESSOR_PASSWORD = 'Prof123!';
const DEV_STUDENT_PASSWORD = 'Student123!';

const SUBJECTS = ['Mathematics', 'Physics', 'Computer Science'] as const;

const PROFESSORS = [
  {
    email: 'prof.math@example.com',
    firstName: 'Euler',
    lastName: 'Gauss',
    subjectName: 'Mathematics',
  },
  {
    email: 'prof.physics@example.com',
    firstName: 'Marie',
    lastName: 'Curie',
    subjectName: 'Physics',
  },
  {
    email: 'prof.cs@example.com',
    firstName: 'Alan',
    lastName: 'Turing',
    subjectName: 'Computer Science',
  },
] as const;

const STUDENTS = [
  {
    email: 'student1@example.com',
    firstName: 'Student',
    lastName: 'One',
    className: 'Class A',
  },
  {
    email: 'student2@example.com',
    firstName: 'Student',
    lastName: 'Two',
    className: 'Class A',
  },
  {
    email: 'student3@example.com',
    firstName: 'Student',
    lastName: 'Three',
    className: 'Class B',
  },
  {
    email: 'student4@example.com',
    firstName: 'Student',
    lastName: 'Four',
    className: 'Class B',
  },
] as const;

async function main(): Promise<void> {
  if (process.env.NODE_ENV === 'production') {
    throw new Error('Refusing to run database seed when NODE_ENV=production');
  }

  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) {
    throw new Error('DATABASE_URL is required to run database seed');
  }

  const adapter = new PrismaPg({ connectionString: databaseUrl });
  const prisma = new PrismaClient({ adapter });

  try {
    await prisma.settings.upsert({
      where: { id: 'global' },
      update: {},
      create: { id: 'global' },
    });

    const schoolYear = await prisma.schoolYear.upsert({
      where: { label: '2026-2027' },
      update: {
        startDate: new Date('2026-09-01T00:00:00.000Z'),
        endDate: new Date('2027-06-30T00:00:00.000Z'),
        isCurrent: true,
      },
      create: {
        label: '2026-2027',
        startDate: new Date('2026-09-01T00:00:00.000Z'),
        endDate: new Date('2027-06-30T00:00:00.000Z'),
        isCurrent: true,
      },
    });

    const subjectsByName = new Map<string, { id: string; name: string }>();
    for (const name of SUBJECTS) {
      const subject = await prisma.subject.upsert({
        where: { name },
        update: {},
        create: { name },
        select: { id: true, name: true },
      });
      subjectsByName.set(name, subject);
    }

    const classesByName = new Map<string, { id: string; name: string }>();
    for (const name of ['Class A', 'Class B'] as const) {
      const cls = await prisma.class.upsert({
        where: {
          schoolYearId_name: {
            schoolYearId: schoolYear.id,
            name,
          },
        },
        update: {},
        create: {
          name,
          schoolYearId: schoolYear.id,
        },
        select: { id: true, name: true },
      });
      classesByName.set(name, cls);
    }

    const adminPasswordHash = await bcrypt.hash(
      DEV_ADMIN_PASSWORD,
      BCRYPT_COST,
    );
    await prisma.user.upsert({
      where: { email: 'admin@example.com' },
      update: {},
      create: {
        email: 'admin@example.com',
        passwordHash: adminPasswordHash,
        firstName: 'System',
        lastName: 'Admin',
        role: Role.ADMIN,
      },
    });

    const professorBySubjectId = new Map<string, string>();
    for (const prof of PROFESSORS) {
      const subject = subjectsByName.get(prof.subjectName);
      if (!subject) {
        throw new Error(`Missing subject: ${prof.subjectName}`);
      }

      const passwordHash = await bcrypt.hash(
        DEV_PROFESSOR_PASSWORD,
        BCRYPT_COST,
      );
      const user = await prisma.user.upsert({
        where: { email: prof.email },
        update: {},
        create: {
          email: prof.email,
          passwordHash,
          firstName: prof.firstName,
          lastName: prof.lastName,
          role: Role.PROFESSOR,
        },
        select: { id: true },
      });

      await prisma.professorProfile.upsert({
        where: { userId: user.id },
        update: { subjectId: subject.id },
        create: {
          userId: user.id,
          subjectId: subject.id,
        },
      });

      professorBySubjectId.set(subject.id, user.id);
    }

    for (const cls of classesByName.values()) {
      for (const subject of subjectsByName.values()) {
        const professorId = professorBySubjectId.get(subject.id);
        if (!professorId) {
          throw new Error(`Missing professor for subject: ${subject.name}`);
        }

        await prisma.classSubject.upsert({
          where: {
            classId_subjectId: {
              classId: cls.id,
              subjectId: subject.id,
            },
          },
          update: { professorId },
          create: {
            classId: cls.id,
            subjectId: subject.id,
            professorId,
          },
        });
      }
    }

    for (const student of STUDENTS) {
      const cls = classesByName.get(student.className);
      if (!cls) {
        throw new Error(`Missing class: ${student.className}`);
      }

      const passwordHash = await bcrypt.hash(DEV_STUDENT_PASSWORD, BCRYPT_COST);
      const user = await prisma.user.upsert({
        where: { email: student.email },
        update: {},
        create: {
          email: student.email,
          passwordHash,
          firstName: student.firstName,
          lastName: student.lastName,
          role: Role.STUDENT,
        },
        select: { id: true },
      });

      await prisma.enrollment.upsert({
        where: {
          studentId_schoolYearId: {
            studentId: user.id,
            schoolYearId: schoolYear.id,
          },
        },
        update: { classId: cls.id },
        create: {
          studentId: user.id,
          classId: cls.id,
          schoolYearId: schoolYear.id,
        },
      });
    }

    const [
      settingsCount,
      schoolYearsCount,
      subjectsCount,
      classesCount,
      usersCount,
      professorProfilesCount,
      classSubjectsCount,
      enrollmentsCount,
    ] = await Promise.all([
      prisma.settings.count(),
      prisma.schoolYear.count(),
      prisma.subject.count(),
      prisma.class.count(),
      prisma.user.count(),
      prisma.professorProfile.count(),
      prisma.classSubject.count(),
      prisma.enrollment.count(),
    ]);

    console.log('Database seed summary:', {
      settings: settingsCount,
      schoolYears: schoolYearsCount,
      subjects: subjectsCount,
      classes: classesCount,
      users: usersCount,
      professorProfiles: professorProfilesCount,
      classSubjects: classSubjectsCount,
      enrollments: enrollmentsCount,
    });
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error: unknown) => {
  console.error('Seed failed:', error);
  process.exitCode = 1;
});
