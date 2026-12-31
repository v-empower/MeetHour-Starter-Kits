<?php

declare(strict_types=1);

namespace Drupal\meethour_kit\Kit;

use Drupal\Core\Database\Connection;
use Drupal\Core\Database\Statement\FetchAs;

/**
 * The kit's data, in the Drupal site's own database (Drupal's database API).
 *
 * The tables are declared in meethour_kit.install (hook_schema): sessions, bookings, orders, webhook events and
 * settings (small JSON values by name: "seeded", the host's Meeting settings, the Meet Hour access token). The same
 * code runs on SQLite (the Docker image), MySQL / MariaDB and PostgreSQL. SQL written here names tables in braces
 * ({meethour_kit_sessions}), as Drupal wants, and uses named placeholders.
 */
final class Store {

  public const SESSIONS = 'meethour_kit_sessions';

  public const BOOKINGS = 'meethour_kit_bookings';

  public const ORDERS = 'meethour_kit_orders';

  public const EVENTS = 'meethour_kit_webhook_events';

  public const SETTINGS = 'meethour_kit_settings';

  public function __construct(private readonly Connection $db) {}

  /**
   * The rows of a SELECT, as arrays by column name; $limit / $offset page through them.
   *
   * @return list<array<string, mixed>>
   *   The rows.
   */
  public function all(string $sql, array $args = [], ?int $limit = NULL, int $offset = 0): array {
    $statement = $limit === NULL ? $this->db->query($sql, $args) : $this->db->queryRange($sql, $offset, $limit, $args);

    return $statement->fetchAll(FetchAs::Associative);
  }

  /**
   * The first row of a SELECT, or NULL.
   */
  public function one(string $sql, array $args = []): ?array {
    return $this->all($sql, $args, 1)[0] ?? NULL;
  }

  /**
   * The first column of the first row of a SELECT, or NULL.
   */
  public function value(string $sql, array $args = []): mixed {
    $value = $this->db->queryRange($sql, 0, 1, $args)->fetchField();

    return $value === FALSE ? NULL : $value;
  }

  /**
   * A row by id, or NULL.
   */
  public function find(string $table, string $id): ?array {
    return $this->one('SELECT * FROM {' . $table . '} WHERE id = :id', [':id' => $id]);
  }

  /**
   * Add a row.
   */
  public function insert(string $table, array $row): void {
    $this->db->insert($table)->fields($row)->execute();
  }

  /**
   * Change the rows whose columns have the $where values; the number of rows changed.
   */
  public function update(string $table, array $fields, array $where): int {
    $query = $this->db->update($table)->fields($fields);
    foreach ($where as $column => $value) {
      $query->condition($column, $value);
    }

    return (int) $query->execute();
  }

  /**
   * Delete the rows matching the conditions: [column, value, operator] each.
   */
  public function delete(string $table, array $conditions): int {
    $query = $this->db->delete($table);
    foreach ($conditions as [$column, $value, $operator]) {
      $query->condition($column, $value, $operator);
    }

    return (int) $query->execute();
  }

  /**
   * Run a change as one transaction; nested calls become savepoints of the outer one.
   */
  public function transaction(callable $fn): mixed {
    $transaction = $this->db->startTransaction();
    try {
      $result = $fn();
      $transaction->commitOrRelease();

      return $result;
    }
    catch (\Throwable $e) {
      $transaction->rollBack();
      throw $e;
    }
  }

  /**
   * A setting's value (JSON in the settings table), or $default.
   */
  public function setting(string $name, mixed $default = NULL): mixed {
    $value = $this->value('SELECT value FROM {' . self::SETTINGS . '} WHERE name = :name', [':name' => $name]);

    return $value === NULL ? $default : json_decode((string) $value, TRUE);
  }

  /**
   * Keep a setting.
   */
  public function putSetting(string $name, mixed $value): void {
    $this->db->merge(self::SETTINGS)
      ->keys(['name' => $name])
      ->fields(['value' => json_encode($value, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE)])
      ->execute();
  }

  /**
   * Forget a setting.
   */
  public function forgetSetting(string $name): void {
    $this->db->delete(self::SETTINGS)->condition('name', $name)->execute();
  }

}
