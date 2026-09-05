/** Authoring policy only; shipped content schemas must still accept historical names. */
export function characterNameIssue(displayName: string): string | null {
  return /[:：]/u.test(displayName)
    ? '角色名称不能包含中英文冒号（:、：），请直接填写姓名，可使用「·」。'
    : null;
}
