//! PowerShell 命令构建(Windows 的 pwsh / Windows PowerShell / wt 及第三方宿主共用),
//! 与 cmd.rs 同理不依赖 Win32:引号规则与环境变量赋值在各平台都测得到。
//! 启动(launch_shell)与宿主选择仍在 windows.rs。

use crate::adapters::EnvVar;

/// PowerShell 单引号字面量:唯一转义是单引号字符写两遍。PowerShell 把 `'` 与弯引号
/// `‘ ’ ‚ ‛` 都当单引号(about_Quoting_Rules),只转义 ASCII 的那个,路径里的 `’` 会
/// 提前结束字符串、后面的内容成了命令(Wake 0.10.3,70bc03d)。`$`、反引号、反斜杠
/// 全是普通字符,且命令行经 CreateProcessW 以 UTF-16 直达,无 codepage 折损
pub(super) fn ps_quote(s: &str) -> String {
    let mut quoted = String::with_capacity(s.len() + 2);
    quoted.push('\'');
    for c in s.chars() {
        if matches!(c, '\'' | '\u{2018}' | '\u{2019}' | '\u{201A}' | '\u{201B}') {
            quoted.push(c);
        }
        quoted.push(c);
    }
    quoted.push('\'');
    quoted
}

/// PowerShell 方言:`Set-Location -LiteralPath 'dir' -ErrorAction Stop;
/// & 'cli' 'args…'`。-LiteralPath 防路径里的 `[ ]` 被当通配符;
/// **-ErrorAction Stop 不可省**:Windows PowerShell 5.1 不认 `&&`,而
/// Set-Location 默认是 non-terminating error,裸 `;` 会在 cd 失败后照样
/// 起 agent——落进错误的工作目录且 AgentRouter 已报成功(dsh 的 workspace 完全
/// 由启动目录决定,后果尤重)。加了它才与 POSIX 的 `cd X && cmd`、
/// cmd 宿主的 `cd /d X && …` 同为失败即止(2026-08-25 review)。
pub(super) fn ps_line(cli: &str, args: &[String], cwd: Option<&str>, env: &[EnvVar]) -> String {
    let core = ps_call(cli, args, env);
    match cwd {
        Some(dir) => format!(
            "Set-Location -LiteralPath {} -ErrorAction Stop; {core}",
            ps_quote(dir)
        ),
        None => core,
    }
}

/// 调用段(无 cd):`& 'cli' 'args…'`,要设环境变量时前面加 `$env:NAME = '值'; `
/// (`AgentAdapter::resume_env`)。wt 宿主用它配合 `-d` 传工作目录——wt 对命令行做
/// 无视引号的 `;` 分面板切分,cd 交给 wt 自己的 -d,环境变量那句的分号靠 wt_escape 转义。
pub(super) fn ps_call(cli: &str, args: &[String], env: &[EnvVar]) -> String {
    let mut core: String = env
        .iter()
        .map(|(name, value)| format!("$env:{name} = {}; ", ps_quote(value)))
        .collect();
    core.push_str("& ");
    core.push_str(&ps_quote(cli));
    for a in args {
        core.push(' ');
        core.push_str(&ps_quote(a));
    }
    core
}

#[cfg(test)]
mod tests {
    use super::{ps_call, ps_line, ps_quote};

    #[test]
    fn quotes_paths_and_arguments() {
        assert_eq!(
            ps_line(
                r"C:\Tools\agent.cmd",
                &["--resume".into(), "abc-123".into()],
                Some(r"D:\O'Brien\100%"),
                &[],
            ),
            r"Set-Location -LiteralPath 'D:\O''Brien\100%' -ErrorAction Stop; & 'C:\Tools\agent.cmd' '--resume' 'abc-123'"
        );
    }

    /// 恢复要带的环境变量(Wake #83):PowerShell 用 `$env:` 赋值、单引号照常转义,赋值只在
    /// 切到项目目录之后、调用之前
    #[test]
    fn sets_resume_environment_before_the_call() {
        assert_eq!(
            ps_line(
                "codex",
                &["resume".into(), "abc-123".into()],
                Some(r"D:\work"),
                &[("CODEX_HOME", r"C:\Users\O'Brien\.codex-api".into())],
            ),
            r"Set-Location -LiteralPath 'D:\work' -ErrorAction Stop; $env:CODEX_HOME = 'C:\Users\O''Brien\.codex-api'; & 'codex' 'resume' 'abc-123'"
        );
        assert_eq!(
            ps_call("codex", &["resume".into()], &[("CODEX_HOME", "C:\\x".into())]),
            r"$env:CODEX_HOME = 'C:\x'; & 'codex' 'resume'"
        );
    }

    /// 弯引号也是 PowerShell 的单引号,同样写两遍:不然 `’` 会提前结束字符串,
    /// 后面的 `; Write-Output INJECTED` 就成了一条命令
    #[test]
    fn doubles_every_single_quote_character() {
        assert_eq!(
            ps_line(
                "codex",
                &["resume".into(), "abc-123".into()],
                Some("D:\\O\u{2018}Brien\u{201A}\u{201B}"),
                &[(
                    "CODEX_HOME",
                    "C:\\data\\codex\u{2019}; Write-Output INJECTED; #".into(),
                )],
            ),
            "Set-Location -LiteralPath 'D:\\O\u{2018}\u{2018}Brien\u{201A}\u{201A}\u{201B}\u{201B}' -ErrorAction Stop; \
             $env:CODEX_HOME = 'C:\\data\\codex\u{2019}\u{2019}; Write-Output INJECTED; #'; & 'codex' 'resume' 'abc-123'"
        );
        // 引号之外的字符(双引号、`$`、反引号)原样
        assert_eq!(ps_quote("a\"$`b"), "'a\"$`b'");
    }
}
