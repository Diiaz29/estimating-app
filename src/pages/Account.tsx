import Loading from '../components/Loading'
import ProfileNameForm from '../components/ProfileNameForm'
import { ReadingSetting } from '../components/AiReading'
import { LockSetting } from '../components/AppLock'
import { AlertSettings } from '../components/PhoneAlerts'
import { useAuth } from '../lib/auth'

export default function Account() {
  const { profile, refreshProfile } = useAuth()
  if (!profile) return <Loading />
  return (
    <div className="zaid-page zaid-account max-w-2xl">
      <h1>My profile</h1>
      <ProfileNameForm key={profile.id} profile={profile} onSaved={refreshProfile} />
      <LockSetting userId={profile.id} />
      <AlertSettings userId={profile.id} />
      <ReadingSetting userId={profile.id} />
      <p className="profile-policy"><a href="/privacy.html" target="_blank" rel="noopener">Privacy policy</a></p>
    </div>
  )
}
