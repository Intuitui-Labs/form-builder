import { useEffect, useState } from 'react';
import { router, useLocalSearchParams } from 'expo-router';
import { ActionButton } from '../components/FeedoraUi';
import { FormScreen, LinkButton, Notice, TextField, describeAccountError } from '../components/AccountFormKit';
import { accountPort, useFeedora } from '../feedora';

type Step = 'request' | 'confirm' | 'done';

const RESET_ERRORS: Record<string, string> = {
  invalid_token: 'This reset code is invalid or has expired. Request a new one.',
  invalid_field: 'Enter the e-mail address you signed up with.',
};

/**
 * Forgot password → e-mailed code → new password (API M2.5).
 * Also opened by the e-mail's deep link: feedora://reset-password?uid=…&token=…
 */
export default function ResetPasswordScreen() {
  const params = useLocalSearchParams<{ uid?: string; token?: string; email?: string }>();
  const { openWelcome } = useFeedora();
  const [step, setStep] = useState<Step>('request');
  const [email, setEmail] = useState(params.email ?? '');
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const supported = Boolean(accountPort.requestPasswordReset && accountPort.confirmPasswordReset);

  useEffect(() => {
    if (params.uid && params.token) {
      setCode(`${params.uid}:${params.token}`);
      setStep('confirm');
      setInfo('Choose a new password for your account.');
    }
  }, [params.uid, params.token]);

  const requestCode = async () => {
    if (!email.trim() || !email.includes('@')) {
      setError('Enter the e-mail address you signed up with.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await accountPort.requestPasswordReset!(email);
      setInfo(`If an account exists for ${email.trim()}, we sent a reset code. It can take a minute to arrive.`);
      setStep('confirm');
    } catch (err) {
      setError(describeAccountError(err, RESET_ERRORS));
    } finally {
      setBusy(false);
    }
  };

  const confirmReset = async () => {
    if (!code.includes(':')) {
      setError('Paste the whole reset code from the e-mail (it contains a colon).');
      return;
    }
    if (password.length < 8) {
      setError('Use at least 8 characters for your new password.');
      return;
    }
    if (password !== confirm) {
      setError('The two passwords do not match.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await accountPort.confirmPasswordReset!(code, password);
      setStep('done');
      setInfo(null);
    } catch (err) {
      setError(describeAccountError(err, RESET_ERRORS));
    } finally {
      setBusy(false);
    }
  };

  if (!supported) {
    return (
      <FormScreen eyebrow="Account" title="Reset password">
        <Notice tone="info" text="Password reset is available when Feedora is connected to the research server." />
      </FormScreen>
    );
  }

  return (
    <FormScreen
      eyebrow="Account"
      title={step === 'done' ? 'Password updated' : 'Reset password'}
      subtitle={step === 'request' ? 'We will e-mail you a one-time reset code.' : undefined}
    >
      <Notice tone="error" text={error} />
      {step !== 'done' ? <Notice tone="info" text={info} /> : null}

      {step === 'request' ? (
        <>
          <TextField
            label="E-mail"
            value={email}
            onChangeText={setEmail}
            keyboardType="email-address"
            autoComplete="email"
            textContentType="emailAddress"
            placeholder="you@example.org"
          />
          <ActionButton label={busy ? 'Sending…' : 'Send reset code'} onPress={requestCode} disabled={busy} />
          <LinkButton label="I already have a code" onPress={() => { setError(null); setStep('confirm'); }} />
        </>
      ) : null}

      {step === 'confirm' ? (
        <>
          <TextField
            label="Reset code"
            value={code}
            onChangeText={setCode}
            autoCorrect={false}
            placeholder="Paste the code from the e-mail"
            hint="Or open the link in the e-mail on this phone."
          />
          <TextField
            label="New password"
            value={password}
            onChangeText={setPassword}
            secureTextEntry
            autoComplete="new-password"
            textContentType="newPassword"
          />
          <TextField
            label="Repeat new password"
            value={confirm}
            onChangeText={setConfirm}
            secureTextEntry
            autoComplete="new-password"
            textContentType="newPassword"
          />
          <ActionButton label={busy ? 'Saving…' : 'Set new password'} onPress={confirmReset} disabled={busy} />
          <LinkButton label="Send a new code" onPress={() => { setError(null); setStep('request'); }} />
        </>
      ) : null}

      {step === 'done' ? (
        <>
          <Notice tone="success" text="Your password has been changed. Sign in with the new password." />
          <ActionButton
            label="Sign in"
            onPress={() => {
              router.navigate('/' as never);
              openWelcome();
            }}
          />
        </>
      ) : null}
    </FormScreen>
  );
}
