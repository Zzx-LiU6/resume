import type { ResumeData, SectionMeta } from "./resume-types"

export const DEFAULT_SECTIONS: SectionMeta[] = [
  { type: "intro", visible: true, column: "right" },
  { type: "education", visible: true, column: "right" },
  { type: "work", visible: true, column: "right" },
  { type: "internship", visible: true, column: "right" },
  { type: "project", visible: true, column: "right" },
  { type: "campus", visible: true, column: "right" },
  { type: "skills", visible: true, column: "left" },
  { type: "awards", visible: true, column: "left" },
  { type: "evaluation", visible: true, column: "right" },
]

export const MOCK_DATA: ResumeData = {
  personal: {
    fullName: "",
    gender: "",
    birthDate: "",
    phone: "",
    email: "",
    city: "",
    jobIntention: "",
    photo: "",
  },
  intro:
    "",
  evaluation:
    "",
  education: [
    {
      id: "edu1",
      school: "",
      major: "",
      degree: "",
      start: "",
      end: "",
      untilNow: false,
      gpa: "",
      courses: "",
    },
  ],
  work: [
    {
      id: "work1",
      org: "",
      role: "",
      start: "",
      end: "",
      untilNow: false,
      bullets: [
        "",
        "",
        "",
      ],
    },
  ],
  internship: [
    {
      id: "int1",
      org: "",
      role: "",
      start: "",
      end: "",
      untilNow: false,
      bullets: [
        "",
        "",
      ],
    },
  ],
  project: [
    {
      id: "proj1",
      name: "",
      role: "",
      start: "",
      end: "",
      untilNow: false,
      intro:
        "",
      skills: "",
    },
  ],
  campus: [
    {
      id: "camp1",
      org: "",
      role: "",
      start: "",
      end: "",
      untilNow: false,
      bullets: [
        "",
        "",
      ],
    },
  ],
  awards: [
    {
      id: "award1",
      name: "",
      issuer: "",
      date: "",
    },
    {
      id: "award2",
      name: "",
      issuer: "",
      date: "",
    },
  ],
  skills: [],
}
