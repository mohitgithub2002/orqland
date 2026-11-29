import { bookingModeEnum, serviceBookingStatusEnum, serviceSessionStatusEnum, serviceTypeEnum } from '@/infrastructure/database/schema';
import { gqlEnumFrom } from '@/core/utils/gql-enum';
import { BOOKING_QUEUES } from '../../helpers/booking-queues';

export const ServiceTypeGql = gqlEnumFrom(serviceTypeEnum.enumValues, 'ServiceType');
export const BookingModeGql = gqlEnumFrom(bookingModeEnum.enumValues, 'ServiceBookingMode');
export const ServiceBookingStatusGql = gqlEnumFrom(serviceBookingStatusEnum.enumValues, 'ServiceBookingStatus');
export const ServiceSessionStatusGql = gqlEnumFrom(serviceSessionStatusEnum.enumValues, 'ServiceSessionStatus');
export const BookingQueueGql = gqlEnumFrom(BOOKING_QUEUES, 'BookingQueue');
