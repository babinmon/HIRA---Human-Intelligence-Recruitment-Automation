import { motion } from 'framer-motion'
import { Brain, BarChart2, Star, FileText, ArrowRight, Zap } from 'lucide-react'
import { useInterviewStore } from '../store/interview'

const features = [
  { icon: Brain,     title: 'Semantic RAG Retrieval',  desc: '50,000 question vectors — questions adapt to your profile in real time.' },
  { icon: BarChart2, title: 'Live 10-Dimension Scoring', desc: 'Every answer updates Communication, Leadership, EQ and 7 more competencies.' },
  { icon: Star,      title: 'STAR Method Analysis',    desc: 'Structured storytelling is detected and rewarded automatically.' },
  { icon: FileText,  title: 'Explainable Report',      desc: 'Full JSON report with evidence, strengths, gaps and a hiring recommendation.' },
]

const container = {
  hidden: {},
  show:   { transition: { staggerChildren: 0.09 } },
}
const item = {
  hidden: { opacity: 0, y: 20 },
  show:   { opacity: 1, y: 0, transition: { duration: 0.4 } },
}

export default function WelcomePage() {
  const setPage = useInterviewStore((s) => s.setPage)

  return (
    <div className="relative flex-1 flex flex-col items-center justify-center px-4 py-16 overflow-hidden min-h-screen">

      {/* Background orbs */}
      <div className="pointer-events-none absolute inset-0 overflow-hidden">
        <div className="orb-blue  absolute -top-32 -left-32 w-[600px] h-[600px] rounded-full opacity-60" />
        <div className="orb-green absolute -bottom-32 -right-32 w-[500px] h-[500px] rounded-full opacity-40" />
      </div>

      <motion.div
        variants={container}
        initial="hidden"
        animate="show"
        className="relative z-10 w-full max-w-2xl flex flex-col items-center gap-8"
      >
        {/* Logo */}
        <motion.div variants={item} className="flex flex-col items-center gap-3">
          <div className="w-20 h-20 rounded-3xl bg-brand-400/10 border border-brand-400/30 flex items-center justify-center glow-ring">
            <span className="text-4xl">🎯</span>
          </div>
          <div className="text-center">
            <h1 className="text-5xl font-bold text-white tracking-tight">
              HI<span className="text-brand-400">RA</span>
            </h1>
            <p className="text-slate-400 text-sm mt-1 tracking-widest uppercase">
              Recruitment Platform
            </p>
          </div>
        </motion.div>

        {/* Tagline */}
        <motion.div variants={item} className="text-center">
          <p className="text-xl text-slate-300 font-medium">
            Adaptive Candidate Intelligence Engine
          </p>
          <p className="text-slate-500 text-sm mt-2 max-w-md">
            An AI-powered HR interview that adapts in real time to your answers,
            scores 10 competency dimensions, and generates a full hiring report.
          </p>
        </motion.div>

        {/* Feature cards */}
        <motion.div variants={item} className="w-full grid grid-cols-1 sm:grid-cols-2 gap-3">
          {features.map(({ icon: Icon, title, desc }) => (
            <div
              key={title}
              className="card-sm p-4 flex gap-3 hover:border-brand-400/40 transition-colors duration-200"
            >
              <div className="w-9 h-9 rounded-lg bg-brand-400/10 border border-brand-400/20 flex items-center justify-center shrink-0">
                <Icon className="w-4 h-4 text-brand-400" />
              </div>
              <div>
                <p className="text-sm font-semibold text-slate-200">{title}</p>
                <p className="text-xs text-slate-500 mt-0.5 leading-relaxed">{desc}</p>
              </div>
            </div>
          ))}
        </motion.div>

        {/* Stats row */}
        <motion.div variants={item} className="flex items-center gap-8 text-center">
          {[
            { val: '1.25M', label: 'Questions' },
            { val: '10',    label: 'Competencies' },
            { val: '4',     label: 'STAR Components' },
          ].map(({ val, label }) => (
            <div key={label}>
              <div className="text-2xl font-bold text-brand-400">{val}</div>
              <div className="text-xs text-slate-500 uppercase tracking-wide">{label}</div>
            </div>
          ))}
        </motion.div>

        {/* CTA */}
        <motion.div variants={item} className="w-full flex flex-col items-center gap-3">
          <button
            onClick={() => setPage('onboard')}
            className="btn-primary w-full max-w-xs text-base py-3 shadow-lg shadow-brand-400/20"
          >
            <Zap className="w-4 h-4" />
            Start Interview
            <ArrowRight className="w-4 h-4" />
          </button>
          <p className="text-xs text-slate-600">
            ~15–20 minutes · No login required · Results saved locally
          </p>
        </motion.div>
      </motion.div>
    </div>
  )
}
