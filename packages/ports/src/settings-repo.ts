export interface SettingsRepo {
  get(key: string): Promise<string | null>;
  set(key: string, value: string): Promise<void>;
  getMany(keys: string[]): Promise<Record<string, string | null>>;
  getAll(): Promise<Record<string, string>>;
}
