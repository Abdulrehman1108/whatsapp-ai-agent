import { login } from './actions'
import styles from './login.module.css'

export default function LoginPage(props: { searchParams: Promise<{ message: string }> }) {
  // Since we are using Next 16 we likely don't actually need to unwrap params right here for basic errors, but doing it correctly.
  return (
    <div className={styles.container}>
      <form className={styles.formContainer} action={login}>
        <div className={styles.header}>
          <h1 className={styles.title}>Welcome Back</h1>
          <p className={styles.subtitle}>Sign in to your QuickShip dashboard</p>
        </div>
        
        <div className={styles.inputGroup}>
          <label className={styles.label} htmlFor="email">Email</label>
          <input className={styles.input} id="email" name="email" type="email" required />
        </div>
        
        <div className={styles.inputGroup}>
          <label className={styles.label} htmlFor="password">Password</label>
          <input className={styles.input} id="password" name="password" type="password" required />
        </div>
        
        <button className={styles.button} formAction={login}>Sign In</button>
      </form>
    </div>
  )
}
