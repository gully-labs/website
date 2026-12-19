type Page = { count: number } | null
/** kre8 before its launch: the social service answers and holds no posts and no accounts. An unread list (null) is not an answer. */
export const notLiveYet = (posts: Page, people: Page) => posts?.count === 0 && people?.count === 0
