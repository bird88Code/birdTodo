import * as React from 'react';
import { useNavigate } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useApp } from '@/lib/app-context';

export function LoginPage() {
  const { login, register, user } = useApp();
  const navigate = useNavigate();
  const [mode, setMode] = React.useState('login');
  const [email, setEmail] = React.useState('');
  const [password, setPassword] = React.useState('');
  const [name, setName] = React.useState('');
  const [error, setError] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);

  React.useEffect(() => {
    if (user) navigate('/today', { replace: true });
  }, [user, navigate]);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      if (mode === 'login') await login(email.trim(), password);
      else await register(email.trim(), password, name.trim() || email.split('@')[0]);
      navigate('/today', { replace: true });
    } catch (err: any) {
      setError(err?.message || '登录失败');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex min-h-dvh items-center justify-center bg-muted/40 px-4 py-10">
      <div className="w-full max-w-sm rounded-xl border bg-card p-6 shadow-sm">
        <div className="mb-6 flex items-center gap-2.5">
          <span className="flex size-9 items-center justify-center rounded-lg bg-primary text-primary-foreground">台</span>
          <div>
            <h1 className="text-base font-semibold">副业工作台</h1>
            <p className="text-xs text-muted-foreground">今天、全部待办、日历、灵感与项目</p>
          </div>
        </div>

        <Tabs value={mode} onValueChange={setMode}>
          <TabsList className="grid w-full grid-cols-2">
            <TabsTrigger value="login">登录</TabsTrigger>
            <TabsTrigger value="register">注册</TabsTrigger>
          </TabsList>
          <form onSubmit={submit} className="mt-4 space-y-3">
            <TabsContent value="login" className="m-0" />
            <TabsContent value="register" className="m-0">
              <div className="space-y-1.5 pb-3">
                <Label htmlFor="name">称呼</Label>
                <Input id="name" value={name} onChange={(e) => setName(e.target.value)} placeholder="老代" />
              </div>
            </TabsContent>
            <div className="space-y-1.5">
              <Label htmlFor="email">邮箱</Label>
              <Input
                id="email"
                type="email"
                autoComplete="username"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                required
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="password">密码</Label>
              <Input
                id="password"
                type="password"
                autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="至少 8 位"
                required
              />
            </div>
            {error ? <p className="text-xs text-destructive">{error}</p> : null}
            <Button type="submit" className="w-full" disabled={busy}>
              {busy ? '处理中…' : mode === 'login' ? '登录' : '创建账号'}
            </Button>
          </form>
        </Tabs>

        <p className="mt-4 text-[11px] leading-relaxed text-muted-foreground">
          一台自建服务供所有设备登录，数据只有这一份。首次登录的设备时区会作为账号默认时区。
        </p>
      </div>
    </div>
  );
}
