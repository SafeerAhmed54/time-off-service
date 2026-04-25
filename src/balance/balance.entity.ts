import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  VersionColumn,
  Unique,
} from 'typeorm';

@Entity('employee_balances')
@Unique(['employeeId', 'locationId', 'leaveType'])
export class EmployeeBalance {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ nullable: false })
  employeeId: string;

  @Column({ nullable: false })
  locationId: string;

  @Column({ nullable: false })
  leaveType: string;

  @Column('decimal', { nullable: false })
  balance: number;

  @Column({ type: 'datetime', nullable: true })
  lastSyncedAt: Date | null;

  @VersionColumn()
  version: number;
}
