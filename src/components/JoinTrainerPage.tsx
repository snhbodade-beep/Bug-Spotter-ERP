import React, { useEffect, useState } from "react";
import {
  ArrowLeft,
  Award,
  Briefcase,
  CheckCircle2,
  Eye,
  EyeOff,
  FileText,
  GraduationCap,
  Lock,
  Mail,
  Phone,
  ShieldAlert,
  ShieldCheck,
  Upload,
  User as UserIcon
} from "lucide-react";
import { mapFirebaseAuthError } from "../firebase";
import { submitTeacherApplication } from "../services/teacherService";

export interface JoinTrainerInviteContext {
  inviteId?: string;
  inviteToken?: string;
  email?: string;
  name?: string;
}

interface JoinTrainerPageProps {
  inviteContext?: JoinTrainerInviteContext | null;
  onBackToSignIn: () => void;
  onSubmitted: (uid: string, warnings: string[]) => Promise<void> | void;
}

export default function JoinTrainerPage({
  inviteContext,
  onBackToSignIn,
  onSubmitted
}: JoinTrainerPageProps) {
  const [name, setName] = useState(inviteContext?.name || "");
  const [email, setEmail] = useState(inviteContext?.email || "");
  const [phone, setPhone] = useState("");
  const [qualification, setQualification] = useState("");
  const [skillsInput, setSkillsInput] = useState("");
  const [experienceYears, setExperienceYears] = useState("2");
  const [experienceSummary, setExperienceSummary] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);

  const [photoFile, setPhotoFile] = useState<File | null>(null);
  const [photoPreviewUrl, setPhotoPreviewUrl] = useState<string>("");
  const [resumeFile, setResumeFile] = useState<File | null>(null);

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (inviteContext?.name && !name) setName(inviteContext.name);
    if (inviteContext?.email && !email) setEmail(inviteContext.email);
  }, [inviteContext, name, email]);

  useEffect(() => {
    return () => {
      if (photoPreviewUrl) {
        URL.revokeObjectURL(photoPreviewUrl);
      }
    };
  }, [photoPreviewUrl]);

  const handlePhotoChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setError("");
    const file = e.target.files?.[0] || null;
    if (!file) {
      setPhotoFile(null);
      if (photoPreviewUrl) URL.revokeObjectURL(photoPreviewUrl);
      setPhotoPreviewUrl("");
      return;
    }
    if (!file.type.startsWith("image/")) {
      setError("Profile photo must be an image file (PNG, JPG, WEBP).");
      return;
    }
    if (file.size > 2 * 1024 * 1024) {
      setError("Profile photo must be 2 MB or smaller.");
      return;
    }
    if (photoPreviewUrl) URL.revokeObjectURL(photoPreviewUrl);
    setPhotoFile(file);
    setPhotoPreviewUrl(URL.createObjectURL(file));
  };

  const handleResumeChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setError("");
    const file = e.target.files?.[0] || null;
    if (!file) {
      setResumeFile(null);
      return;
    }
    const allowedDocs = [
      "application/pdf",
      "application/msword",
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
    ];
    const extOk = /\.(pdf|doc|docx)$/i.test(file.name);
    if (!allowedDocs.includes(file.type) && !extOk) {
      setError("Resume must be a PDF, DOC, or DOCX file.");
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setError("Resume file must be 5 MB or smaller.");
      return;
    }
    setResumeFile(file);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");

    const parsedSkills = skillsInput
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);

    if (!name.trim() || !email.trim() || !phone.trim() || !qualification.trim()) {
      setError("Please fill in your full name, email, phone, and qualification.");
      return;
    }
    if (parsedSkills.length === 0) {
      setError("Enter at least one teaching skill (comma-separated, e.g. React, Playwright, SQL).");
      return;
    }
    if (password.length < 6) {
      setError("Weak password: please choose at least 6 characters.");
      return;
    }
    if (password !== confirmPassword) {
      setError("Passwords do not match. Please re-enter and confirm your password.");
      return;
    }

    setSubmitting(true);
    try {
      const { uid, warnings } = await submitTeacherApplication({
        name: name.trim(),
        email: email.trim(),
        password,
        phone: phone.trim(),
        qualification: qualification.trim(),
        skills: parsedSkills,
        experienceYears: Math.max(0, Number(experienceYears || 0)),
        experienceSummary: experienceSummary.trim() || undefined,
        photoFile,
        resumeFile,
        inviteId: inviteContext?.inviteId,
        inviteToken: inviteContext?.inviteToken
      });
      await onSubmitted(uid, warnings);
    } catch (err: any) {
      const mapped = mapFirebaseAuthError(err);
      setError(mapped || err?.message || "Failed to submit trainer application.");
    } finally {
      setSubmitting(false);
    }
  };

  const hasInvite = Boolean(inviteContext?.inviteId);

  return (
    <div className="min-h-screen bg-[#0F172A] font-sans flex flex-col justify-center items-center p-4 sm:p-6 antialiased selection:bg-[#6366F1] selection:text-white relative overflow-hidden">
      <div className="pointer-events-none absolute inset-0 overflow-hidden">
        <div className="absolute -top-28 -right-24 w-96 h-96 rounded-full bg-[#3730A3]/25 blur-3xl"></div>
        <div className="absolute -bottom-28 -left-24 w-96 h-96 rounded-full bg-[#22D3EE]/12 blur-3xl"></div>
      </div>

      <div className="w-full max-w-2xl bg-[#1E293B] border border-[#334155] shadow-[0_20px_50px_rgba(2,6,23,0.55)] rounded-[16px] p-6 sm:p-8 space-y-5 relative z-10">
        <div className="flex items-start justify-between gap-4 border-b border-[#334155] pb-4">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-[12px] bg-gradient-to-br from-[#3730A3] to-[#6366F1] flex items-center justify-center shadow-lg text-white shrink-0">
              <GraduationCap className="w-6 h-6" />
            </div>
            <div>
              <h1 className="text-lg font-bold text-[#F1F5F9] tracking-tight">Join as Trainer / Faculty</h1>
              <p className="text-xs text-[#94A3B8]">
                BugSpotter ERP &middot; Submit your teaching profile for administrator approval
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onBackToSignIn}
            className="text-xs text-[#94A3B8] hover:text-[#F1F5F9] font-semibold inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[8px] border border-[#334155] bg-[#0F172A] transition-colors shrink-0 cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" /> Sign In
          </button>
        </div>

        {hasInvite ? (
          <div className="bg-emerald-500/10 border border-emerald-500/30 rounded-[10px] p-3 text-xs text-emerald-200 flex items-start gap-2.5">
            <CheckCircle2 className="w-4 h-4 text-[#10B981] shrink-0 mt-0.5" />
            <div>
              <span className="font-semibold">Admin Invitation Detected:</span> Complete your profile below to link your application to invitation{" "}
              <code className="font-mono text-[#34D399]">{inviteContext?.inviteId}</code>. Your account remains in{" "}
              <strong className="text-white">Pending</strong> status until an admin reviews and assigns batches.
            </div>
          </div>
        ) : (
          <div className="bg-[#0F172A] border border-[#334155] rounded-[10px] p-3 text-[11px] text-[#94A3B8] flex items-start gap-2.5">
            <ShieldCheck className="w-4 h-4 text-[#34D399] shrink-0 mt-0.5" />
            <span>
              New trainer accounts always enter <strong className="text-[#F1F5F9]">Pending</strong> verification. An administrator must approve your application and assign cohorts before portal access is enabled.
            </span>
          </div>
        )}

        {error && (
          <div className="bg-rose-500/10 border border-rose-500/35 text-rose-200 text-xs rounded-[10px] p-3 flex gap-2 items-start font-semibold">
            <ShieldAlert className="w-4 h-4 text-[#F43F5E] shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div className="space-y-1.5">
              <label className="text-[11px] font-semibold text-[#CBD5E1] uppercase tracking-wider block">
                Full Name *
              </label>
              <div className="relative">
                <UserIcon className="w-4 h-4 text-[#64748B] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  required
                  placeholder="e.g. Rohan Deshmukh"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="w-full bg-[#0F172A] border border-[#334155] focus:border-[#8B5CF6] text-[#F1F5F9] placeholder:text-[#64748B] rounded-[10px] pl-9 pr-3 py-2 text-xs outline-none"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="text-[11px] font-semibold text-[#CBD5E1] uppercase tracking-wider block">
                Email Address *
              </label>
              <div className="relative">
                <Mail className="w-4 h-4 text-[#64748B] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="email"
                  required
                  readOnly={Boolean(inviteContext?.email)}
                  placeholder="trainer@example.com"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className={`w-full bg-[#0F172A] border border-[#334155] focus:border-[#8B5CF6] text-[#F1F5F9] placeholder:text-[#64748B] rounded-[10px] pl-9 pr-3 py-2 text-xs outline-none ${
                    inviteContext?.email ? "opacity-80 cursor-not-allowed" : ""
                  }`}
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="text-[11px] font-semibold text-[#CBD5E1] uppercase tracking-wider block">
                Phone Number *
              </label>
              <div className="relative">
                <Phone className="w-4 h-4 text-[#64748B] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="tel"
                  required
                  placeholder="+91 98765 43210"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  className="w-full bg-[#0F172A] border border-[#334155] focus:border-[#8B5CF6] text-[#F1F5F9] placeholder:text-[#64748B] rounded-[10px] pl-9 pr-3 py-2 text-xs font-mono outline-none"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="text-[11px] font-semibold text-[#CBD5E1] uppercase tracking-wider block">
                Highest Qualification *
              </label>
              <div className="relative">
                <Award className="w-4 h-4 text-[#64748B] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  required
                  placeholder="e.g. B.Tech Computer Science / ISTQB"
                  value={qualification}
                  onChange={(e) => setQualification(e.target.value)}
                  className="w-full bg-[#0F172A] border border-[#334155] focus:border-[#8B5CF6] text-[#F1F5F9] placeholder:text-[#64748B] rounded-[10px] pl-9 pr-3 py-2 text-xs outline-none"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="text-[11px] font-semibold text-[#CBD5E1] uppercase tracking-wider block">
                Core Skills (comma separated) *
              </label>
              <input
                type="text"
                required
                placeholder="e.g. Manual Testing, Playwright, React, SQL"
                value={skillsInput}
                onChange={(e) => setSkillsInput(e.target.value)}
                className="w-full bg-[#0F172A] border border-[#334155] focus:border-[#8B5CF6] text-[#F1F5F9] placeholder:text-[#64748B] rounded-[10px] px-3 py-2 text-xs outline-none"
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-[11px] font-semibold text-[#CBD5E1] uppercase tracking-wider block">
                Teaching / Industry Experience (Years) *
              </label>
              <div className="relative">
                <Briefcase className="w-4 h-4 text-[#64748B] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="number"
                  required
                  min={0}
                  max={60}
                  step="0.5"
                  value={experienceYears}
                  onChange={(e) => setExperienceYears(e.target.value)}
                  className="w-full bg-[#0F172A] border border-[#334155] focus:border-[#8B5CF6] text-[#F1F5F9] rounded-[10px] pl-9 pr-3 py-2 text-xs font-mono outline-none"
                />
              </div>
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="text-[11px] font-semibold text-[#CBD5E1] uppercase tracking-wider block">
              Experience Summary (Optional)
            </label>
            <textarea
              maxLength={600}
              rows={2}
              placeholder="Briefly highlight courses taught, lab mentoring, or industry domain experience..."
              value={experienceSummary}
              onChange={(e) => setExperienceSummary(e.target.value)}
              className="w-full bg-[#0F172A] border border-[#334155] focus:border-[#8B5CF6] text-[#F1F5F9] placeholder:text-[#64748B] rounded-[10px] px-3 py-2 text-xs outline-none"
            />
          </div>

          {/* Photo & Resume Uploads */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div className="bg-[#0F172A] border border-[#334155] rounded-[10px] p-3 space-y-2">
              <label className="text-[11px] font-semibold text-[#CBD5E1] uppercase tracking-wider flex items-center justify-between">
                <span>Profile Photo (Max 2 MB)</span>
                {photoFile && <span className="text-[#34D399] font-normal lowercase">attached</span>}
              </label>
              <div className="flex items-center gap-3">
                {photoPreviewUrl ? (
                  <img
                    src={photoPreviewUrl}
                    alt="Preview"
                    className="w-10 h-10 rounded-[10px] object-cover border border-[#334155] shrink-0"
                  />
                ) : (
                  <div className="w-10 h-10 rounded-[10px] bg-[#1E293B] border border-[#334155] flex items-center justify-center text-[#64748B] shrink-0">
                    <Upload className="w-4 h-4" />
                  </div>
                )}
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  onChange={handlePhotoChange}
                  className="text-[11px] text-[#94A3B8] file:mr-2 file:py-1 file:px-2.5 file:rounded-md file:border-0 file:text-[11px] file:font-semibold file:bg-[#3730A3] file:text-white hover:file:bg-[#4F46E5] cursor-pointer w-full"
                />
              </div>
            </div>

            <div className="bg-[#0F172A] border border-[#334155] rounded-[10px] p-3 space-y-2">
              <label className="text-[11px] font-semibold text-[#CBD5E1] uppercase tracking-wider flex items-center justify-between">
                <span>Resume / CV (PDF/DOC, Max 5 MB)</span>
                {resumeFile && <span className="text-[#34D399] font-normal lowercase">attached</span>}
              </label>
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-[10px] bg-[#1E293B] border border-[#334155] flex items-center justify-center text-[#22D3EE] shrink-0">
                  <FileText className="w-4 h-4" />
                </div>
                <div className="min-w-0 flex-1">
                  <input
                    type="file"
                    accept=".pdf,.doc,.docx,application/pdf,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
                    onChange={handleResumeChange}
                    className="text-[11px] text-[#94A3B8] file:mr-2 file:py-1 file:px-2.5 file:rounded-md file:border-0 file:text-[11px] file:font-semibold file:bg-[#3730A3] file:text-white hover:file:bg-[#4F46E5] cursor-pointer w-full"
                  />
                  {resumeFile && (
                    <div className="text-[10px] text-[#94A3B8] truncate mt-1 font-mono">
                      {resumeFile.name} ({Math.max(1, Math.round(resumeFile.size / 1024))} KB)
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div className="space-y-1.5">
              <label className="text-[11px] font-semibold text-[#CBD5E1] uppercase tracking-wider block">
                Password *
              </label>
              <div className="relative">
                <Lock className="w-4 h-4 text-[#64748B] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type={showPassword ? "text" : "password"}
                  required
                  minLength={6}
                  autoComplete="new-password"
                  placeholder="Minimum 6 characters"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full bg-[#0F172A] border border-[#334155] focus:border-[#8B5CF6] text-[#F1F5F9] placeholder:text-[#64748B] rounded-[10px] pl-9 pr-9 py-2 text-xs outline-none"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? "Hide password" : "Show password"}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#64748B] hover:text-[#CBD5E1] p-1"
                >
                  {showPassword ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                </button>
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="text-[11px] font-semibold text-[#CBD5E1] uppercase tracking-wider block">
                Confirm Password *
              </label>
              <div className="relative">
                <Lock className="w-4 h-4 text-[#64748B] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type={showPassword ? "text" : "password"}
                  required
                  minLength={6}
                  autoComplete="new-password"
                  placeholder="Re-enter password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  className="w-full bg-[#0F172A] border border-[#334155] focus:border-[#8B5CF6] text-[#F1F5F9] placeholder:text-[#64748B] rounded-[10px] pl-9 pr-3 py-2 text-xs outline-none"
                />
              </div>
            </div>
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="w-full bg-gradient-to-r from-[#3730A3] to-[#6366F1] hover:brightness-110 disabled:opacity-50 text-white font-semibold text-xs py-2.5 px-4 rounded-[10px] transition-all duration-200 shadow-lg cursor-pointer flex items-center justify-center gap-2"
          >
            <GraduationCap className="w-4 h-4" />
            <span>{submitting ? "Submitting Trainer Application..." : "Submit Trainer Application"}</span>
          </button>
        </form>
      </div>
    </div>
  );
}
