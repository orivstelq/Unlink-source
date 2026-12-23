"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import styles from "../account.module.css";
export function SettingsNavigation() {
  const pathname = usePathname();
  return (
    <nav aria-label="Settings" className={styles.settingsNavigation}>
      <p>Settings</p>
      {[
        ["Profile", "/settings/profile"],
        ["Interests", "/settings/interests"],
        ["Account", "/settings/account"],
        ["Appearance", "/settings/account#appearance"],
        ["Privacy", "/settings/account#privacy"],
        ["Activity", "/notifications"],
        ["Security", "/settings/account#sessions-heading"],
      ].map(([label, href]) => (
        <Link key={href} href={href} prefetch={false} aria-current={pathname === href ? "page" : undefined}>
          {label}
        </Link>
      ))}
    </nav>
  );
}
