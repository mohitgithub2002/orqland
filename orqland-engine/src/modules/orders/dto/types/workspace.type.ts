import { Field, ID, Int, ObjectType } from '@nestjs/graphql';

@ObjectType('WorkspaceAdmin')
export class WorkspaceAdminType {
  @Field(() => ID) userId: string;
  @Field() orqUserId: string;
  @Field() displayName: string;
  @Field(() => String, { nullable: true }) phone: string | null;
  /** OWNER | ADMIN */
  @Field() role: 'OWNER' | 'ADMIN';
  @Field(() => Date, { nullable: true }) addedAt: Date | null;
}

@ObjectType('ProductPreparationTime')
export class ProductPreparationTimeType {
  @Field(() => ID) listingId: string;
  @Field() title: string;
  @Field(() => String, { nullable: true }) imageUrl: string | null;
  /** The product's own time; null = uses the workspace default. */
  @Field(() => Int, { nullable: true }) preparationMinutes: number | null;
  /** What Start Preparation suggests for this product. */
  @Field(() => Int) effectiveMinutes: number;
}
