// ── Competency keys ──────────────────────────────────────────────────────────
export type CompetencyKey =
  | 'communication'
  | 'confidence'
  | 'leadership'
  | 'teamwork'
  | 'problem_solving'
  | 'adaptability'
  | 'decision_making'
  | 'professionalism'
  | 'emotional_intelligence'
  | 'learning_ability'

export const COMPETENCY_LABELS: Record<CompetencyKey, string> = {
  communication:          'Communication',
  confidence:             'Confidence',
  leadership:             'Leadership',
  teamwork:               'Teamwork',
  problem_solving:        'Problem Solving',
  adaptability:           'Adaptability',
  decision_making:        'Decision Making',
  professionalism:        'Professionalism',
  emotional_intelligence: 'Emotional IQ',
  learning_ability:       'Learning Ability',
}

export const COMPETENCY_KEYS = Object.keys(COMPETENCY_LABELS) as CompetencyKey[]

// ── API shapes ───────────────────────────────────────────────────────────────
export interface CompetencyData {
  score:    number
  evidence: string[]
}

export interface Turn {
  question_number: number
  question:        string
  category:        string
  difficulty:      'Easy' | 'Medium' | 'Hard'
  source_type:     string
  is_followup:     boolean
}

export interface SessionState {
  phase:                string
  question_count:       number
  should_end:           boolean
  performance_level:    'strong' | 'average' | 'weak'
  average_score:        number
  overall_score:        number
  covered_categories:   string[]
  covered_competencies: string[]
  scores:               Record<CompetencyKey, CompetencyData>
  current_turn:         Turn | null
  max_questions:        number
}

export interface AnalysisMeta {
  word_count:  number
  depth_score: number
  star_pct:    number
  star_missing: string[]
  positive_kw: number
  is_vague:    boolean
}

export interface AnswerResponse {
  interview_complete: boolean
  analysis:           AnalysisMeta
  state:              SessionState
  report:             Report | null
  next_turn:          Turn | null
}

export interface StartResponse {
  session_id: string
  greeting:   string
  state:      SessionState
}

// ── Report ────────────────────────────────────────────────────────────────────
export type Recommendation = 'Strong Hire' | 'Hire' | 'Borderline' | 'No Hire'
export type ConfidenceLevel = 'High' | 'Medium' | 'Low'

export interface Report {
  candidate_name:        string
  candidate_role:        string
  candidate_experience:  string
  interview_date:        string
  duration_minutes:      number
  questions_asked:       number
  candidate_summary:     string

  communication:          CompetencyData
  confidence:             CompetencyData
  leadership:             CompetencyData
  teamwork:               CompetencyData
  problem_solving:        CompetencyData
  adaptability:           CompetencyData
  decision_making:        CompetencyData
  professionalism:        CompetencyData
  emotional_intelligence: CompetencyData
  learning_ability:       CompetencyData

  strengths:               string[]
  areas_for_improvement:   string[]
  behavioral_observations: string[]

  overall_score:          number
  recommendation:         Recommendation
  recommendation_reason:  string
  confidence_level:       ConfidenceLevel
}

// ── Chat message ──────────────────────────────────────────────────────────────
export type MessageRole = 'ai' | 'user' | 'system'

export interface ChatMessage {
  id:        string
  role:      MessageRole
  text:      string
  timestamp: number
  meta?:     AnalysisMeta
}

// ── Candidate form ────────────────────────────────────────────────────────────
export interface CandidateForm {
  name:       string
  role:       string
  experience: string
}

export const ROLES = [
  'Software Engineer',
  'Data Scientist',
  'Product Manager',
  'DevOps Engineer',
  'UX Designer',
  'HR Specialist',
  'QA Analyst',
  'Marketing Associate',
  'Other',
] as const

export const EXPERIENCE_LEVELS = [
  'intern',
  'fresher',
  '1 year',
  '2 years',
  '3 years',
  '4 years',
  '5 years',
  '6 years',
  '7+ years',
] as const
