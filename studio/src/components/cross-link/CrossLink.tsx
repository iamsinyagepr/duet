import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { APP, consoleHref, siteHref } from '../../lib/origins';

/**
 * A link that may cross between the site and the console: a router link when
 * [app] is the app this is running in, a full link to the other app's
 * address when it isn't. For components both apps render (Studio's docs, the
 * cookie notice); a page that only ever lives in one app uses Link.
 */
export function CrossLink({
  app,
  to,
  className,
  children,
  ...rest
}: {
  app: 'site' | 'console';
  to: string;
  className?: string;
  children: ReactNode;
  'aria-label'?: string;
  title?: string;
}) {
  if (app === APP)
    return (
      // A path in this app, checked only as a string: it's shared code, typed against neither tree.
      <Link to={to as never} className={className} {...rest}>
        {children}
      </Link>
    );
  return (
    <a href={app === 'console' ? consoleHref(to) : siteHref(to)} className={className} {...rest}>
      {children}
    </a>
  );
}
