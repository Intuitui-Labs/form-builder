import { useEffect, useRef, useState } from 'react';
import { router } from 'expo-router';
import { ActionButton } from '../components/FeedoraUi';
import { FormScreen, LinkButton, Notice, TextField, describeAccountError } from '../components/AccountFormKit';
import { accountPort, useFeedora } from '../feedora';

const RESEND_SECONDS = 30;
const VERIFY_ERRORS: Record<string, string> = {
  invalid_code: 'That code is not right. Check the latest e-mail and try again.',
  code_expired: 'This code has expired. Send a new one.',
  no_code: 'Send yourself a code first.',
  too_many_attempts: 'Too many wrong codes. Send a new one.',
};

/** Enter the 6-digit e-mail code (API M2.6). Verification is optional: nothing is blocked without it. */
export default function VerifyEmailScreen() {
  const { authUser, openWelcome } = useFeedora();
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [cooldown, setCooldown] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);
  const supported = Boolean(accountPort.requestEmailVerification && accountPort.confirmEmailVerification);

  useEffect(() => () => { if (timer.current) clearInterval(timer.current); }, []);

  const startCooldown = () => {
    setCooldown(RESEND_SECONDS);
    if (timer.current) clearInterval(timer.current);
    timer.current = setInterval(() => {
      setCooldown((value) => {
        if (value <= 1 && timer.current) {
          clearInterval(timer.current);
          timer.current = null;
        }
        return Math.max(0, value - 1);
      });
    }, 1000);
  };

  const sendCode = async () => {
    setBusy(true);
    setError(null);
    try {
      const result = await accountPort.requestEmailVerification!();
      if (result.alreadyVerified) {
        setInfo('Your e-mail is already verified.');
      } else {
        setSent(true);
        setInfo(`We sent a 6-digit code to ${authUser?.email ?? 'your e-mail'}. It expires in 10 minutes.`);
        startCooldown();
      }
    } catch (err) {
      setError(describeAccountError(err, VERIFY_ERRORS));
    } finally {
      setBusy(false);
    }
  };

  const confirmCode = async () => {
    const digits = code.replace(/\D/g, '');
    if (digits.length !== 6) {
      setError('Enter the 6 digits from the e-mail.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await accountPort.confirmEmailVerification!(digits);
      setInfo(null);
    } catch (err) {
      setError(describeAccountError(err, VERIFY_ERRORS));
    } finally {
      setBusy(false);
    }
  };

  if (!authUser) {
    return (
      <FormScreen eyebrow="Account" title="Verify your e-mail">
        <Notice text="Sign in to verify your e-mail address." />
        <ActionButton label="Sign in" onPress={openWelcome} />
      </FormScreen>
    );
  }

  if (!supported) {
    return (
      <FormScreen eyebrow="Account" title="Verify your e-mail">
        <Notice text="E-mail verification is available when Feedora is connected to the research server." />
      </FormScreen>
    );
  }

  if (authUser.emailVerified) {
    return (
      <FormScreen eyebrow="Account" title="E-mail verified">
        <Notice tone="success" text={`${authUser.email} is verified. Thank you!`} />
        <ActionButton label="Done" onPress={() => (router.canGoBack() ? router.back() : router.navigate('/' as never))} />
      </FormScreen>
    );
  }

  return (
    <FormScreen
      eyebrow="Account"
      title="Verify your e-mail"
      subtitle="Optional, but it helps you recover your account and keeps research records trustworthy."
    >
      <Notice tone="error" text={error} />
      <Notice text={info} />
      {!sent ? (
        <ActionButton label={busy ? 'Sending…' : `Send a code to ${authUser.email}`} onPress={sendCode} disabled={busy} />
      ) : (
        <>
          <TextField
            label="6-digit code"
            value={code}
            onChangeText={(value) => setCode(value.replace(/\D/g, '').slice(0, 6))}
            keyboardType="number-pad"
            autoComplete="one-time-code"
            textContentType="oneTimeCode"
            maxLength={6}
            placeholder="123456"
          />
          <ActionButton label={busy ? 'Checking…' : 'Verify'} onPress={confirmCode} disabled={busy} />
          <LinkButton
            label={cooldown > 0 ? `Resend code in ${cooldown}s` : 'Resend code'}
            onPress={() => { if (cooldown === 0 && !busy) void sendCode(); }}
          />
        </>
      )}
    </FormScreen>
  );
}
